# NABA ERP

Business management system for NABA Global Limited. Project rules are in [CLAUDE.md](CLAUDE.md).

Needs Node.js 24.7 or newer.

## Connect Supabase (once)

1. In the Supabase dashboard open **Connect** and copy the **Session pooler** address (port 5432).
2. Copy `backend/.env.example` to `backend/.env`, paste the address after `DATABASE_URL=` and put the database password in it.
3. Create the tables and the first company with its admin:

```bash
cd backend
npm install
npm run db:migrate
npm run company:create
```

4. Optional: `npm run platform-admin:create` adds someone who manages companies and plans. Use an
   email that no company uses.

After pulling new code run `npm install` and `npm run db:migrate` again.

## Run locally

```bash
# API on http://localhost:4000/api/v1
cd backend
npm run dev

# Web app on http://localhost:3000
cd frontend
npm install
npm run dev
```

To try the app without Supabase, run `npm run test:server` instead of `npm run dev` in `backend`.
It uses a temporary database with made-up users and prints how to sign in. Nothing is kept.

## Backups

Every night at two, the API saves everything of every active company in an encrypted file of its
own, and keeps the files for 30 days. If the server was off at that time, it does so when it is on
again. Without `BACKUP_KEY` no backups are made, and in production the API does not start.

Company admins see them under **Settings > Backups** and can ask to go back to one. The platform
decides, and gets a separate, suspended company with exactly what the backup had.

```bash
cd backend
npm run backup:key    # once: puts BACKUP_KEY into .env
npm run backup:test   # every month: tries the newest backup of every company, leaves nothing behind
```

Keep a copy of `BACKUP_KEY` outside the server: without it, no backup can ever be read again. Set
`BACKUP_DIR` to a folder on another disk, or to one that is copied to another place.

If the database itself is gone, make an empty one, put its address in `.env` and run:

```bash
npm run db:migrate
npm run platform-admin:create
npm run backup:restore -- backups/<company>/<backup>.naba
```

Then activate the company in the platform console and invite its admin again with the same email.

## Checks

Run in either folder: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

The backend tests use a temporary database in memory, which does one thing at a time. To also test
what happens when many people work at once, put the address of a Postgres on this computer in
`TEST_DATABASE_URL`. The tests make a new database there and remove it when they are done.

In `frontend`, `npm run test:e2e` checks the app in Chrome on phone, tablet and desktop sizes.

`node scripts/test-report.mjs phase-1` runs everything and saves the results with screenshots in
`test-reports/`, which stays out of git.
