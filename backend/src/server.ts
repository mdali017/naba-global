import { createApp } from "./app.js";
import { env, keepAliveTimeout } from "./config/env.js";
import { startBackupJob } from "./jobs/backups.job.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { closePrinter } from "./services/print/pdf.service.js";

const server = createApp().listen(env.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, "Server failed to start");
    process.exit(1);
  }
  logger.info(`API listening on http://localhost:${env.PORT}/api/v1`);
});

server.keepAliveTimeout = keepAliveTimeout;
const stopBackupJob = startBackupJob();

function shutdown(signal: string) {
  logger.info(`${signal} received, closing server`);
  stopBackupJob();
  server.close(async () => {
    await closePrinter();
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
