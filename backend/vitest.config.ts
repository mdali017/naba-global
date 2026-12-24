import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    env: { NODE_ENV: "test", LOG_LEVEL: "silent" },
    globalSetup: "src/testing/global-setup.ts",
    setupFiles: "src/testing/setup-env.ts",
    // The files share one test database, which takes one connection at a time.
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
