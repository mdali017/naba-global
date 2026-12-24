import { describe, expect, it } from "vitest";
import { findDatabaseUrlProblem, readDatabaseUrl } from "./database-url.js";

const supabase = "postgresql://postgres.abc:secret@aws-0-x.pooler.supabase.com:5432/postgres";

describe("database address", () => {
  it("encrypts every connection that leaves this machine", () => {
    const { pool, cliUrl } = readDatabaseUrl(supabase);

    expect(pool.ssl).toEqual({ rejectUnauthorized: false });
    expect(new URL(cliUrl).searchParams.get("sslmode")).toBe("require");
  });

  it("cannot be downgraded by options in the address", () => {
    const { pool, cliUrl } = readDatabaseUrl(`${supabase}?sslmode=disable&schema=public`);

    expect(pool.connectionString).toBe(supabase);
    expect(new URL(cliUrl).searchParams.get("sslmode")).toBe("require");
    expect(new URL(cliUrl).searchParams.get("schema")).toBe("erp");
  });

  it.each([
    [supabase.replace("secret", "[YOUR-PASSWORD]"), "replace"],
    [supabase.replace("5432", "6543"), "Session pooler"],
    ["https://abc.supabase.co", "not a valid"],
    ["postgresql://user:pa#ss@host:5432/db", "not a valid"],
  ])("explains a wrong address without repeating it", (url, hint) => {
    const problem = findDatabaseUrlProblem(url);

    expect(problem).toContain(hint);
    expect(problem).not.toContain("secret");
  });
});
