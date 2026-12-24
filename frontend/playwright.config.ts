import { defineConfig } from "@playwright/test";

const port = 3100;
const apiPort = 4100;
export const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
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
      command: `npm run build && npm run start -- -p ${port}`,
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
