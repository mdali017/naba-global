/**
 * Runs every check of both apps and saves the results and screenshots for a test report:
 *
 *   node scripts/test-report.mjs phase-1
 *   node scripts/test-report.mjs phase-2 purchase inventory   (only these parts get screenshots)
 *
 * With TEST_DATABASE_URL (see backend/src/testing/global-setup.ts) the tests about many people at
 * the same moment run too. Without it they are listed as not run.
 *
 * Writes test-reports/<phase>/all-tests.md and test-reports/<phase>/screenshots/. Not in git.
 */
import { execSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

const [phase, ...parts] = process.argv.slice(2);
if (!/^[\w-]+$/.test(phase ?? "")) throw new Error("Usage: node scripts/test-report.mjs phase-1");

const root = resolve(import.meta.dirname, "..");
const folder = join(root, "test-reports", phase);
const results = mkdtempSync(join(tmpdir(), "naba-report-"));
mkdirSync(join(folder, "screenshots"), { recursive: true });

const checks = [];
function run(name, app, command, env = {}) {
  const started = Date.now();
  return new Promise((done) => {
    let output = "";
    const child = spawn(command, { cwd: join(root, app), shell: true, env: { ...process.env, ...env } });
    child.stdout.on("data", (text) => (output += text));
    child.stderr.on("data", (text) => (output += text));
    child.on("close", (code) => {
      checks.push({ name, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000) });
      if (code !== 0) console.log(`--- ${name} failed\n${output.slice(-4000)}`);
      done();
    });
  });
}

const vitest = (file, options = "") =>
  `npx vitest run ${options} --reporter=json --outputFile="${join(results, file)}"`;

// First on its own: it writes type files that the build in the browser tests reads.
await run("Frontend: type check", "frontend", "npm run typecheck");
await Promise.all([
  run("Backend: type check", "backend", "npm run typecheck"),
  run("Backend: lint", "backend", "npm run lint"),
  run("Backend: build", "backend", "npx tsc -p tsconfig.build.json"),
  run("Backend: tests, part 1", "backend", vitest("api-1.json", "--shard=1/2")),
  run("Backend: tests, part 2", "backend", vitest("api-2.json", "--shard=2/2")),
  run("Frontend: lint", "frontend", "npm run lint"),
  run("Frontend: unit tests", "frontend", vitest("unit.json")),
]);
// After the others, because on a busy computer the browser tests run out of time. In two halves,
// each with a database of its own, since one test database only does one thing at a time.
await run("Frontend: build", "frontend", "npm run build");
const browserTests = (half, port) =>
  run(
    `Frontend: browser tests, part ${half}`,
    "frontend",
    `npx playwright test --shard=${half}/2 --workers=3 --reporter=list,json`,
    {
      E2E_BUILT: "1",
      E2E_PORT: String(port),
      PLAYWRIGHT_JSON_OUTPUT_NAME: join(results, `browser-${half}.json`),
      PROOF_DIR: join(folder, "screenshots"),
      ...(parts.length > 0 && { PROOF_ONLY: parts.join(",") }),
    },
  );
await Promise.all([browserTests(1, 3100), browserTests(2, 3200)]);

const read = (file) => {
  try {
    return JSON.parse(readFileSync(join(results, file), "utf8"));
  } catch {
    return {};
  }
};
const fromVitest = (file) =>
  (read(file).testResults ?? []).flatMap((suite) =>
    suite.assertionResults.map((test) => ({
      file: relative(root, suite.name).replaceAll("\\", "/"),
      name: [...test.ancestorTitles, test.title].join(" › "),
      ok: test.status === "passed",
      skipped: test.status !== "passed" && test.status !== "failed",
      ms: test.duration ?? 0,
    })),
  );
const fromPlaywright = (suites = [], path = []) =>
  suites.flatMap((suite) => {
    const names = suite.title === suite.file ? path : [...path, suite.title];
    const tests = suite.specs.map((spec) => ({
      file: `frontend/e2e/${spec.file}`,
      name: [...names, spec.title].join(" › "),
      ok: spec.ok,
      ms: spec.tests.flatMap((test) => test.results).reduce((sum, { duration }) => sum + duration, 0),
    }));
    return [...tests, ...fromPlaywright(suite.suites, names)];
  });

/** Both halves sign in first, so those tests come twice. */
const once = (tests) => [...new Map(tests.map((test) => [test.file + test.name, test])).values()];

const groups = [
  ["Backend (API ও ব্যবসার নিয়ম)", [...fromVitest("api-1.json"), ...fromVitest("api-2.json")]],
  ["Frontend (ছোট অংশের টেস্ট)", fromVitest("unit.json")],
  ["ব্রাউজার (আসল Chrome-এ)", once([1, 2].flatMap((half) => fromPlaywright(read(`browser-${half}.json`).suites)))],
];

const mark = (ok, skipped = false) => (skipped ? "➖ চালানো হয়নি" : ok ? "✅ পাস" : "❌ ফেল");
const cell = (text) => text.replaceAll("|", "\\|").replaceAll("<", "&lt;").replace(/\s+/g, " ");
const table = (heads, rows) =>
  [heads, heads.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");
const git = (command) => execSync(`git ${command}`, { cwd: root, encoding: "utf8" }).trim();

const now = new Intl.DateTimeFormat("bn-BD", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Asia/Dhaka",
}).format(new Date());
const database = process.env.TEST_DATABASE_URL
  ? "Backend: এই কম্পিউটারের অস্থায়ী আসল Postgres, ব্রাউজার: অস্থায়ী টেস্ট ডেটাবেস"
  : "অস্থায়ী টেস্ট ডেটাবেস";
const changed = git("status --porcelain") ? " + এখনো commit না করা বদল" : "";

const lines = [
  `# সব টেস্টের ফল: ${phase}`,
  `- **চালানো হয়েছে:** ${now}\n- **কোড:** \`${git("rev-parse --short HEAD")}\`${changed}\n- **ডেটাবেস:** ${database}। আসল Supabase নয়`,
  "এই ফাইল `node scripts/test-report.mjs` নিজে তৈরি করে। টেস্টের নাম কোডে যেমন আছে তেমনই ইংরেজিতে রাখা।",
  "## সারাংশ",
  table(
    ["ধরন", "মোট", "পাস", "ফেল", "চালানো হয়নি"],
    groups.map(([title, tests]) => {
      const passed = tests.filter((test) => test.ok).length;
      const skipped = tests.filter((test) => test.skipped).length;
      return [title, tests.length, passed, tests.length - passed - skipped, skipped];
    }),
  ),
  table(
    ["যাচাই", "ফল", "সময়"],
    checks.map((check) => [check.name, mark(check.ok), `${check.seconds} সেকেন্ড`]),
  ),
];
for (const [title, tests] of groups) {
  lines.push(`## ${title}`);
  for (const file of [...new Set(tests.map((test) => test.file))].sort()) {
    const rows = tests.filter((test) => test.file === file);
    lines.push(
      `### \`${file}\``,
      table(
        ["টেস্ট", "ফল", "সময়"],
        rows.map((test) => [cell(test.name), mark(test.ok, test.skipped), `${(test.ms / 1000).toFixed(1)} s`]),
      ),
    );
  }
}
writeFileSync(join(folder, "all-tests.md"), `${lines.join("\n\n")}\n`);

for (const [title, tests] of groups) {
  console.log(`${title}: ${tests.filter((test) => test.ok).length}/${tests.length}`);
}
for (const check of checks) console.log(`${check.ok ? "ok  " : "FAIL"} ${check.name} (${check.seconds}s)`);
// A run without results is a failure too, never an empty success.
const complete = groups.every(([, tests]) => tests.length > 0 && tests.every((test) => test.ok || test.skipped));
process.exitCode = complete && checks.every((check) => check.ok) ? 0 : 1;
