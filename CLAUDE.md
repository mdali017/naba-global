# NABA Global ERP: Project Rules

Manufacturing & distribution ERP for NABA Global Limited (construction chemicals, Dhaka).

## Source of truth

1. `NABA_ERP_Software_Requirements_Document.pdf` (SRD v4.2, 14 modules) decides scope.
   Read it with `pdftotext -layout <file> -`.
2. `SRD.txt` is an older 10-module draft. If the two disagree, the PDF wins.
3. The PDF recommends Laravel. The owner chose **Next.js + Express + Supabase** instead of Laravel and MySQL; every other PDF rule still applies.

Build only what the PDF lists as P0. P1/P2 items (payroll, BOM, multi-warehouse, SMS, WhatsApp, POS, etc.) are not built unless the owner asks.

## Stack

| Part | Choice |
|---|---|
| Frontend (`frontend/`) | Next.js App Router, TypeScript, Tailwind CSS, TanStack Query (added with the first list page), next-intl, Recharts |
| Backend (`backend/`) | Express 5, TypeScript, Prisma 7, Zod, decimal.js |
| Database | Supabase (Postgres), used only through the backend. No Supabase client or keys in the frontend |
| Jobs / cache | Redis + BullMQ (large exports, reminders, backups) |
| Files | PDF: HTML rendered by headless Chromium. Excel: ExcelJS |
| Tests | Vitest (unit, integration), Playwright (E2E) |

Two separate npm apps, no monorepo tool. Ask before adding a library that overlaps with one above.

## Folder structure

```
frontend/
  src/
    app/
      (auth)/login/
      (dashboard)/            # sidebar + topbar layout, one folder per module route
      (platform)/             # Platform Super Admin only
    components/
      ui/                     # Button, Input, Modal, Badge ...
      shared/                 # DataTable, PageHeader, StatCard, StatusBadge, FilterBar
      layout/                 # Sidebar, Topbar, ThemeToggle, LanguageToggle
    features/<module>/        # components, hooks, api.ts, schema.ts, types.ts
    lib/                      # api client, formatters, permissions
    messages/                 # en.json, bn.json
    i18n/                     # next-intl setup
    styles/                   # tokens.css (colors), globals.css
    proxy.ts                  # forwards /api/v1 to the backend, sends visitors to sign in
  e2e/                        # Playwright: responsive, sign-in and role tests
backend/
  prisma/                     # schema, migrations, seed
  src/
    config/                   # validated env
    middlewares/              # auth, tenant, permission, validate, error, idempotency
    modules/<module>/         # <module>.routes, .controller, .service, .repository, .schema, .test
    services/                 # shared domain services: ledger, stock, sequence, audit
    jobs/
    scripts/                  # commands run by hand, such as company:create
    testing/                  # temporary test database, made-up users
    lib/                      # prisma, logger, money, errors
    app.ts
    server.ts
```

- Request path: route -> controller -> service -> repository. Business rules live in services; controllers stay thin.
- `app/` pages only compose. Module code goes in `features/<module>`.
- A component moves to `components/shared` once a second module needs it.
- Files are kebab-case, React components PascalCase, DB tables and columns snake_case.

## Modules

| Sidebar group | Items (PDF module no.) |
|---|---|
| Dashboard | Dashboard (1) |
| Sales | Dealers (7), Orders, Deliveries, Invoices, Returns (8), Discount / Commission / VAT (9), Payments & Due (10) |
| Purchase | Suppliers, Purchase Orders, Goods Receipts, Bills, Supplier Payments (4) |
| Factory | Products (3), Inventory (5), Production (6) |
| Finance | Accounts (11), Reports (12) |
| People | Employees, Salary Payments (2) |
| Settings | Settings, Users & Roles, Audit Log (13) |
| Platform | Companies, Plans (14), Platform Super Admin only |

Build order:
- **M1** auth, roles, company isolation, ledger schema, 2, 3, 7, supplier master, 13, 14
- **M2** 4, 5, 6
- **M3** 7, 8, 9, 10
- **M4** 1, 11, 12, remaining settings and salary, data import, UAT

Finish and test one module before starting the next. A module is done when its "Completion criteria" in the PDF pass as automated tests.

## Design

Metis (https://preview.colorlib.com/theme/metis/) is a **layout reference only**: left sidebar, topbar, stat cards, chart cards, data table with status badges. Build our own components; do not copy its code. Leave out its Tools, Go Pro, Analytics, Forms, Elements, Messages, Calendar, Files, Pages and AI screens.

Colors come from nabaglobal.com (navy, red, charcoal). They live in `frontend/src/styles/tokens.css`, which also has status, sidebar and chart colors. Use tokens only, never raw hex in components; Tailwind's own palette is switched off.

| Token | Light | Dark |
|---|---|---|
| `background` | `#F5F5F5` | `#1F212C` |
| `surface` | `#FFFFFF` | `#2A2C38` |
| `text` | `#373737` | `#E8EAF0` |
| `muted` | `#5B6773` | `#AFB5BB` |
| `primary` | `#03045E` | `#8E97FF` |
| `on-primary` | `#FFFFFF` | `#14151D` |
| `accent` | `#D90429` | `#FF6B7F` |
| `danger` | `#C20324` | `#FF8C9B` |

- The site's own navy and red are unreadable on dark surfaces, so dark mode uses the lighter values above. Text contrast stays at 4.5:1 or better in both themes.
- Red is only for the logo, the active menu marker, and danger/overdue states. Normal buttons are `primary`.
- Status is never shown by color alone; always include a label.
- Fonts: Poppins (English), Noto Sans Bengali (Bangla). Columns of numbers use the `numeric` class and are right aligned.
- One primary button per page. No decorative gradients, animations or filler cards.
- **Responsive is mandatory.** Every screen works from 320px phones to wide desktops, in light and dark, in English and Bangla, with no sideways page scroll. Touch targets are at least 44px on phones. Add every new page to `frontend/e2e/responsive.spec.ts`.
- Lists use the shared `DataTable`, which turns rows into label and value pairs when there is no room for columns.
- Every list has search, filter, sort, pagination, and loading, empty and error states.

## Language (English + Bangla)

- No hardcoded UI text. Every string has a key in both `en.json` and `bn.json`, added in the same change.
- Language and theme are user preferences kept in a cookie (`lib/preferences.ts`), not part of the URL, so the server renders the right one at once.
- The API returns error codes; the frontend translates them.
- Format money, numbers and dates only through `lib/formatters`: `en-IN` and `bn-BD` locales, lakh grouping (12,34,567.50), currency BDT, timezone Asia/Dhaka.
- Invoices, challans, receipts and reports print in either language. Check Bangla conjuncts in the real PDF output.

## Business rules that must never break

- **Company isolation:** every tenant table has `company_id`; every query, file, job, cache key and export is scoped by it, taken from the session and never from the request body. Unique keys are per company.
- **Permissions:** checked on the backend for each action (view, create, approve, post, reverse, export). Hiding a button is not security. Sales and Factory users never receive cost or profit fields in an API response unless granted.
- **Money and quantity:** `DECIMAL` only: money 18,2, quantity 18,4, unit cost 18,6. Use decimal.js in code, strings in JSON. Never JS floats.
- **Posted records are immutable:** no edit or delete. Corrections are approved reversals with a reason.
- **Double entry:** every posted journal balances. Stock, due and account balances are derived from ledgers and never edited directly.
- **Atomic posting:** delivery, invoice, stock, receivable and COGS commit in one DB transaction with row locks. Same for production, receipts and payments.
- **Idempotency:** every posting endpoint takes an idempotency key; a retry never creates a second document.
- **No negative stock, no over-reservation,** including with concurrent orders.
- **Pending cheques do not reduce due.** Collection is not profit.
- **VAT, discount and commission rates** are settings, never hardcoded.
- **Audit log** for access, changes, approvals, postings, reversals and exports.
- Timestamps are stored in UTC.

## Database (Supabase)

- Every table lives in the private `erp` schema, never in `public`, which Supabase can expose through its own web API.
- `DATABASE_URL` is the **Session pooler** address (port 5432). Connections are always encrypted; production also needs `DATABASE_CA_CERT`.
- The owner puts the connection string in `backend/.env`. Never ask for the password in chat, print it or commit it.
- Never run tests against Supabase. They use a temporary in-memory Postgres (`src/testing`), which allows one connection at a time, so stock and credit locking must also be tested on a real Postgres.
- `prisma migrate deploy` applies migrations. Never use `migrate dev`, `migrate reset` or `db push` on Supabase: they can delete data.

## API

- Base path `/api/v1`. Success: `{ data, meta }`. Error: `{ error: { code, message, details } }`.
- Validate every body, query and param with Zod before the controller runs.
- State changes are action endpoints: `POST /orders/:id/approve`, not a status field in a PATCH.
- Lists are paginated on the server.

## Security

- Our own server-side sessions, not Supabase Auth: httpOnly, secure, sameSite cookies that can be revoked at once. No tokens in localStorage.
- Argon2id password hashing (Node's built-in), `Origin` check against CSRF, login rate limit, expiring reset links.
- In production the web app sits behind a reverse proxy that sets `X-Forwarded-For`. Next.js passes on whatever the visitor sends, so without it the login rate limit can be bypassed.
- Permission names are in `backend/src/config/permissions.ts`. Protect every route with `authenticate` and `requirePermission`; menu labels use the same names.
- Uploads: check type and size, store privately, serve through authorized links.
- Secrets only in `.env`, never committed. Keep `.env.example` current.
- Escape cells starting with `=`, `+`, `-` or `@` in Excel exports.

## Working rules

- TypeScript strict; no `any` without a comment explaining why.
- Schema changes only through Prisma migrations.
- Before calling work done: lint, typecheck, tests and build pass in the app that changed, and UI changes are checked in the browser in both themes and both languages.
- Stock, ledger, credit and tax logic always ships with tests using the worked examples in the PDF.
- Accounting, VAT, credit and commission policy questions go to the owner; do not guess.
- Use clearly fake seed data. Never commit real dealer or employee data.
