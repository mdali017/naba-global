import { startOfDay } from "../lib/dates.js";
import { logger } from "../lib/logger.js";
import { noteInterrupted, runDueBackups } from "../modules/backups/run-backups.js";
import { backupKey } from "../services/backup/make.js";

const hour = 60 * 60_000;
/** Two at night in Bangladesh, when nobody works. */
const atNight = 2 * hour;
const checkEvery = 10 * 60_000;

/** The last time it was two at night. Every company should have a backup from after that. */
export function lastNight(now: Date) {
  const day = new Date(now.getTime() + 6 * hour).toISOString().slice(0, 10);
  const night = startOfDay(day).getTime() + atNight;
  return new Date(night <= now.getTime() ? night : night - 24 * hour);
}

/**
 * Backs up every company once a night. A server that was off at that time does it when it is on
 * again. Needs no other program: the database remembers what was done, also with several servers.
 */
export function startBackupJob() {
  if (!backupKey()) {
    logger.warn("No backups are made: BACKUP_KEY is missing. Make one with: npm run backup:key");
  }
  let busy = false;
  const check = async () => {
    if (busy) return;
    busy = true;
    try {
      await runDueBackups(lastNight(new Date()));
    } catch (error) {
      logger.error({ err: error }, "Could not look for backups that are due");
    } finally {
      busy = false;
    }
  };
  void noteInterrupted()
    .catch((error: unknown) => logger.error({ err: error }, "Could not note stopped backups"))
    .then(check);
  const timer = setInterval(() => void check(), checkEvery);
  timer.unref();
  return () => clearInterval(timer);
}
