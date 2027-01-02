import { type RequestHandler, Router } from "express";
import { AppError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, currentAuth, requirePermission } from "../../middlewares/authenticate.js";
import { validateQuery } from "../../middlewares/validate-query.js";
import { auditChange, requestMeta } from "../../services/audit.service.js";
import { startPrint } from "../../services/print/layout.js";
import { renderPdf, sendPdf } from "../../services/print/pdf.service.js";
import { buildWorkbook, sendWorkbook } from "../../services/spreadsheet.service.js";
import {
  getFinanceNetProfitSummary,
  getFinanceProductionSummary,
  getFinanceSalesSummary,
} from "./finance-summary.service.js";
import { detailsOf, isWide, printReport, sheetColumns, sheetRows, totalsRow } from "./report.print.js";
import { languageSchema, type ReportQuery, reportSchema } from "./reports.schema.js";
import * as service from "./reports.service.js";

export const reportsRoutes = Router();
const router = reportsRoutes;
type ByKey = RequestHandler<{ key: string }>;

/** Made while the user waits. A longer report has to be asked for in parts. */
const maxRows = { pdf: 3_000, excel: 50_000 };

router.use(authenticate, requirePermission("reports.view"));

router.get("/", validateQuery(languageSchema), (req, res) => {
  const { language } = req.query as unknown as ReportQuery;
  res.json({ data: service.listReports(currentAuth(req), language) });
});

router.get("/finance-sales/summary", validateQuery(reportSchema), async (req, res) => {
  const data = await getFinanceSalesSummary(currentAuth(req), req.query as unknown as ReportQuery);
  res.json({ data });
});

router.get("/finance-production/summary", validateQuery(reportSchema), async (req, res) => {
  const data = await getFinanceProductionSummary(
    currentAuth(req),
    req.query as unknown as ReportQuery,
  );
  res.json({ data });
});

router.get("/finance-net-profit/summary", validateQuery(reportSchema), async (req, res) => {
  const data = await getFinanceNetProfitSummary(
    currentAuth(req),
    req.query as unknown as ReportQuery,
  );
  res.json({ data });
});

const describe: ByKey = async (req, res) => {
  const auth = currentAuth(req);
  const { language } = req.query as unknown as ReportQuery;
  const report = service.findReport(auth, req.params.key);
  res.json({ data: await service.describeReport(auth, report, language) });
};
router.get("/:key/setup", validateQuery(languageSchema), describe);

const show: ByKey = async (req, res) => {
  const auth = currentAuth(req);
  const report = service.findReport(auth, req.params.key);
  res.json(await service.showReport(auth, report, req.query as unknown as ReportQuery));
};
router.get("/:key", validateQuery(reportSchema), show);

/** The whole report on paper or as a sheet. Both have the same rows and sums as the screen. */
const send =
  (kind: keyof typeof maxRows): ByKey =>
  async (req, res) => {
    const auth = currentAuth(req);
    const query = req.query as unknown as ReportQuery;
    const report = service.findReport(auth, req.params.key, "export");
    const max = maxRows[kind];
    const result = await service.runReport(auth, report, query, { skip: 0, take: max });
    if (result.total > max) {
      throw new AppError(422, "REPORT_TOO_LARGE", `More than ${max} rows`, {
        rows: result.total,
        max,
      });
    }
    const print = await startPrint(auth.companyId, query.language);
    const chosen = await service.chosenFilters(auth, report, query, query.language);
    const content =
      kind === "pdf"
        ? await renderPdf(printReport(report, result, query, chosen, print), {
            landscape: isWide(result),
          })
        : await buildWorkbook({
            company: print.company.name,
            title: report.title,
            language: query.language,
            details: detailsOf(report, query, chosen, print),
            columns: sheetColumns(result),
            rows: sheetRows(result, print),
            totals:
              Object.keys(result.totals).length > 0 ? totalsRow(result, print) : undefined,
          });

    const days = report.period === "now" ? print.today : `${query.from}-to-${query.to}`;
    await auditChange(prisma, auth, requestMeta(req), {
      action: kind === "pdf" ? "export.pdf" : "export.list",
      targetType: "report",
      after: { name: report.title.en, count: result.total, from: query.from, to: query.to },
    });
    if (kind === "pdf") sendPdf(res, `${report.key}-${days}`, content);
    else sendWorkbook(res, `${report.key}-${days}`, content);
  };
router.get("/:key/pdf", validateQuery(reportSchema), send("pdf"));
router.get("/:key/export", validateQuery(reportSchema), send("excel"));
