import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Private Postgres schema for every ERP table. Supabase does not expose it to its web API. */
export const databaseSchema = "erp";

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Returns what is wrong with a connection string, without repeating it: it holds a password. */
export function findDatabaseUrlProblem(raw: string): string | undefined {
  if (/\[?YOUR-PASSWORD\]?/i.test(raw)) {
    return "replace [YOUR-PASSWORD] with the database password";
  }
  if (!URL.canParse(raw) || !/^postgres(ql)?:\/\//.test(raw)) {
    return "not a valid Postgres address. Special characters in the password must be percent-encoded";
  }
  if (new URL(raw).port === "6543") {
    return "use the Supabase Session pooler (port 5432). Port 6543 cannot run migrations";
  }
  return undefined;
}

export function isLocalDatabase(raw: string) {
  return localHosts.has(new URL(raw).hostname);
}

/**
 * Turns DATABASE_URL into settings for the app's connection pool and for the Prisma CLI.
 * Anything but a local database is always encrypted, and with a CA file also verified.
 */
export function readDatabaseUrl(raw: string, caFile?: string) {
  const problem = findDatabaseUrlProblem(raw);
  if (problem) throw new Error(`DATABASE_URL: ${problem}`);

  const local = isLocalDatabase(raw);
  // Options in the address would silently override the ones set here.
  const url = new URL(raw);
  url.search = "";

  const cliUrl = new URL(url);
  cliUrl.searchParams.set("schema", databaseSchema);
  if (!local) {
    cliUrl.searchParams.set("sslmode", "require");
    if (caFile) {
      cliUrl.searchParams.set("sslaccept", "strict");
      cliUrl.searchParams.set("sslcert", resolve(caFile));
    }
  }

  const remoteSsl = caFile ? { ca: readFileSync(caFile, "utf8") } : { rejectUnauthorized: false };

  return {
    pool: { connectionString: url.href, ssl: local ? false : remoteSsl },
    cliUrl: cliUrl.href,
  };
}
