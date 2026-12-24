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

## Checks

Run in either folder: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

In `frontend`, `npm run test:e2e` checks the app in Chrome on phone, tablet and desktop sizes.
