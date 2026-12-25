import { defineConfig } from "@playwright/test";

/**
 * With another E2E_PORT, two halves of the tests can run at the same time (--shard=1/2 and 2/2),
 * each with a database of its own. Build once before, and set E2E_BUILT for both.
 */
export const port = Number(process.env.E2E_PORT ?? 3100);
const apiPort = port + 1000;
const start = `npm run start -- -p ${port}`;
export const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  outputDir: `test-results/${port}`,
  fullyParallel: true,
  workers: 4,
  reporter: "list",
  // Some tests follow a document through twenty pages, and the test database works on one thing at
  // a time. Every single check still has to be right within the usual 5 seconds.
  timeout: 60_000,
  use: {
    baseURL,
    // Uses the installed Chrome, so no browser download is needed.
    channel: "chrome",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: "sign-in.setup.ts" },
    { name: "chrome", dependencies: ["setup"] },
  ],
  webServer: [
    {
      command: process.env.E2E_BUILT ? start : `npm run build && ${start}`,
      port,
      timeout: 180_000,
      env: { API_URL: `http://localhost:${apiPort}`, NEXT_TELEMETRY_DISABLED: "1" },
    },
    {
      // A temporary database with made-up users. Never the real one.
      command: "npm --prefix ../backend run test:server",
      url: `http://localhost:${apiPort}/api/v1/health`,
      timeout: 60_000,
      env: { PORT: String(apiPort), WEB_ORIGINS: baseURL, LOG_LEVEL: "warn" },
    },
  ],
});
