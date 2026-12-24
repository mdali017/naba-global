import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";
import { readDatabaseUrl } from "./src/config/database-url.js";

// Variables that are already set win over the file, so tests never reach the real database.
if (existsSync(".env")) process.loadEnvFile(".env");

const { DATABASE_URL, DATABASE_CA_CERT } = process.env;

if (!DATABASE_URL && process.argv.includes("migrate")) {
  throw new Error("DATABASE_URL is empty. Copy it from Supabase into backend/.env, see .env.example");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // `prisma generate` works without a database.
  ...(DATABASE_URL && {
    datasource: { url: readDatabaseUrl(DATABASE_URL, DATABASE_CA_CERT || undefined).cliUrl },
  }),
});
