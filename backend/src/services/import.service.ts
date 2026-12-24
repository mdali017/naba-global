import express, { type RequestHandler, type Router } from "express";
import { z, type ZodType } from "zod";
import type { Permission } from "../config/permissions.js";
import type { MasterKind } from "../generated/prisma/enums.js";
import { type Db, prisma } from "../lib/prisma.js";
import { currentAuth, requirePermission } from "../middlewares/authenticate.js";
import { validateQuery } from "../middlewares/validate-query.js";
import type { AuthContext } from "../modules/auth/auth.repository.js";
import { auditChange, type RequestMeta, requestMeta } from "./audit.service.js";
import {
  buildTemplate,
  type ImportColumn,
  type Language,
  readSheet,
  sendWorkbook,
} from "./spreadsheet.service.js";

export type ImportDefinition<Input> = {
  /** File name and audit action, such as "products" and "product.import". */
  name: string;
  action: string;
  permission: Permission;
  columns: ImportColumn[];
  /** The column that tells records apart. A row whose key exists already is skipped. */
  keyColumn: string;
  /** Columns that hold a name from one of the company's lists. */
  masters: Partial<Record<string, MasterKind>>;
  /** Turns the text of a row into what the normal form would send. */
  toInput: (values: Record<string, string>, masterIds: Record<string, string | null>) => unknown;
  schema: ZodType<Input>;
  findExisting: (db: Db, companyId: string, keys: string[]) => Promise<string[]>;
  /** Keys that have to exist but do not, such as an unknown SKU. */
  findUnknown?: (db: Db, companyId: string, keys: string[]) => Promise<string[]>;
  create: (db: Db, auth: AuthContext, inputs: Input[]) => Promise<void>;
};

type RowError = { column: string; problem: "required" | "invalid" | "unknown" | "repeated" };
type RowResult = {
  row: number;
  key: string;
  status: "new" | "exists" | "invalid";
  errors: RowError[];
};

const lower = (text: string) => text.trim().toLowerCase();
// Stands in for a list entry that will only be made when the import is confirmed.
const placeholder = "00000000-0000-4000-8000-000000000000";

async function checkRows<Input>(
  db: Db,
  auth: AuthContext,
  definition: ImportDefinition<Input>,
  file: unknown,
) {
  const { companyId } = auth;
  const { columns, keyColumn, masters } = definition;
  const rows = await readSheet(file, columns);

  const keys = rows.map((row) => row.values[keyColumn]!).filter(Boolean);
  const existing = new Set((await definition.findExisting(db, companyId, keys)).map(lower));

  const unknown = new Set((await definition.findUnknown?.(db, companyId, keys))?.map(lower));

  const kinds = [...new Set(Object.values(masters))].filter((kind) => kind !== undefined);
  const known = await db.masterValue.findMany({
    where: { companyId, kind: { in: kinds } },
    select: { id: true, kind: true, name: true },
  });
  const masterIds = new Map(known.map(({ id, kind, name }) => [`${kind}:${lower(name)}`, id]));
  // Whoever may edit the lists gets missing entries added. For others they are mistakes.
  const mayAddMasters = auth.permissions.includes("settings.create");
  const missing = new Map<string, { kind: MasterKind; name: string }>();

  const seen = new Set<string>();
  const results: RowResult[] = [];
  for (const { number, values } of rows) {
    const key = values[keyColumn]!;
    const errors: RowError[] = [];
    const wanted: { id: string; kind: MasterKind; name: string }[] = [];

    for (const { key: column, required } of columns) {
      if (required && !values[column]) errors.push({ column, problem: "required" });
    }
    if (key && seen.has(lower(key))) errors.push({ column: keyColumn, problem: "repeated" });
    seen.add(lower(key));
    if (unknown.has(lower(key))) errors.push({ column: keyColumn, problem: "unknown" });

    for (const [column, kind] of Object.entries(masters)) {
      const name = values[column];
      if (!kind || !name) continue;
      const id = `${kind}:${lower(name)}`;
      if (masterIds.has(id)) continue;
      if (mayAddMasters && name.length <= 80) wanted.push({ id, kind, name });
      else errors.push({ column, problem: "unknown" });
    }

    if (errors.length === 0) {
      const parsed = definition.schema.safeParse(toInput(definition, values, masterIds));
      for (const issue of parsed.error?.issues ?? []) {
        errors.push({ column: String(issue.path[0] ?? keyColumn), problem: "invalid" });
      }
    }
    const status = errors.length ? "invalid" : existing.has(lower(key)) ? "exists" : "new";
    if (status === "new") for (const { id, kind, name } of wanted) missing.set(id, { kind, name });
    results.push({ row: number, key, status, errors });
  }
  return { rows, results, missing: [...missing.values()], masterIds };
}

function toInput<Input>(
  { masters, toInput: convert }: ImportDefinition<Input>,
  values: Record<string, string>,
  masterIds: Map<string, string>,
) {
  const ids = Object.fromEntries(
    Object.entries(masters).map(([column, kind]) => {
      const name = values[column];
      return [column, name ? (masterIds.get(`${kind}:${lower(name)}`) ?? placeholder) : null];
    }),
  );
  return convert(values, ids);
}

/** Says what an import would do, without saving anything. */
export async function previewImport<Input>(
  auth: AuthContext,
  definition: ImportDefinition<Input>,
  file: unknown,
) {
  const { results, missing } = await checkRows(prisma, auth, definition, file);
  const columns = definition.columns.map(({ key, header }) => ({ key, header }));
  return { columns, rows: results, newMasters: missing };
}

/**
 * Saves the new and valid rows, all or nothing. The file is checked again, so nothing depends on
 * what the preview said, and sending the same file twice adds nothing.
 */
export async function runImport<Input>(
  auth: AuthContext,
  definition: ImportDefinition<Input>,
  file: unknown,
  meta: RequestMeta,
) {
  const { companyId } = auth;
  return prisma.$transaction(
    async (tx) => {
      const { rows, results, missing, masterIds } = await checkRows(tx, auth, definition, file);
      const accepted = results.filter((result) => result.status === "new");
      if (accepted.length > 0) {
        if (missing.length > 0) {
          const added = await tx.masterValue.createManyAndReturn({
            data: missing.map((entry) => ({ ...entry, companyId })),
            select: { id: true, kind: true, name: true },
          });
          for (const { id, kind, name } of added) masterIds.set(`${kind}:${lower(name)}`, id);
        }
        const byNumber = new Map(rows.map((row) => [row.number, row.values]));
        const inputs = accepted.map(({ row }) =>
          definition.schema.parse(toInput(definition, byNumber.get(row)!, masterIds)),
        );
        await definition.create(tx, auth, inputs);
        await auditChange(tx, auth, meta, {
          action: definition.action,
          targetType: definition.name,
          after: {
            count: accepted.length,
            codes: accepted.map((result) => result.key),
            newListEntries: missing.map((entry) => entry.name),
          },
        });
      }
      const count = (status: RowResult["status"]) =>
        results.filter((result) => result.status === status).length;
      return { added: accepted.length, skipped: count("exists"), invalid: count("invalid") };
    },
    // A large file writes many rows.
    { timeout: 120_000 },
  );
}

export const languageQuery = z.object({ language: z.enum(["en", "bn"]).default("en") });

/** Adds the template, preview and import addresses. Goes before the module's `/:id` routes. */
export function addImportRoutes<Input>(router: Router, definition: ImportDefinition<Input>) {
  const allowed = requirePermission(definition.permission);
  const file = express.raw({ type: () => true, limit: "5mb" });

  const template: RequestHandler = async (req, res) => {
    const { language } = req.query as { language: Language };
    const content = await buildTemplate(definition.columns, language);
    sendWorkbook(res, `${definition.name}-template`, content);
  };
  const preview: RequestHandler = async (req, res) => {
    res.json({ data: await previewImport(currentAuth(req), definition, req.body) });
  };
  const run: RequestHandler = async (req, res) => {
    const data = await runImport(currentAuth(req), definition, req.body, requestMeta(req));
    res.json({ data });
  };

  router.get("/import/template", allowed, validateQuery(languageQuery), template);
  router.post("/import/preview", allowed, file, preview);
  router.post("/import", allowed, file, run);
}
