import { z } from "zod";
import { findDatabaseUrlProblem, isLocalDatabase } from "./database-url.js";

const list = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const trustProxy = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value) : list(value));

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: z
      .string("is missing. Copy it from Supabase, see .env.example")
      .min(1, "is empty. Copy it from Supabase, see .env.example")
      .superRefine((value, context) => {
        const problem = value && findDatabaseUrlProblem(value);
        if (problem) context.addIssue({ code: "custom", message: problem });
      }),
    DATABASE_CA_CERT: z
      .string()
      .optional()
      .transform((value) => value || undefined),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    WEB_ORIGINS: z.string().default("http://localhost:3000").transform(list),
    TRUST_PROXY: z.string().default("loopback").transform(trustProxy),
    ALLOW_UNVERIFIED_DB_SSL: z
      .enum(["true", "false"])
      .optional()
      .transform((value) => value === "true"),
    /** Backups go here, one folder per company. Best on another disk, or one that is copied elsewhere. */
    BACKUP_DIR: z
      .string()
      .optional()
      .transform((value) => value || "backups"),
    /** Encrypts the backups. Without it none are made. */
    BACKUP_KEY: z
      .string()
      .optional()
      .transform((value) => value || undefined)
      .pipe(
        z
          .string()
          .regex(/^[0-9a-f]{64}$/i, "is not a key. Make one with: npm run backup:key")
          .optional(),
      ),
    CHROME_PATH: z
      .string()
      .optional()
      .transform((value) => value || undefined),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
  })
  .refine(
    (value) =>
      value.NODE_ENV !== "production" ||
      value.ALLOW_UNVERIFIED_DB_SSL ||
      value.DATABASE_CA_CERT !== undefined ||
      isLocalDatabase(value.DATABASE_URL),
    {
      path: ["DATABASE_CA_CERT"],
      message: "is required in production, so the database's identity is verified",
    },
  )
  .refine((value) => value.NODE_ENV !== "production" || value.BACKUP_KEY !== undefined, {
    path: ["BACKUP_KEY"],
    message: "is required in production, so there are backups. Make one with: npm run backup:key",
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  throw new Error(`Invalid environment variables:\n${z.prettifyError(parsed.error)}`);
}

export const env = parsed.data;

/**
 * How long an unused connection stays open. The web app keeps its connections to the API and uses
 * them again. With Node's 5 seconds one was sometimes closed just as a request came in, which the
 * visitor saw as an error.
 */
export const keepAliveTimeout = 75_000;
