/** Run with `npm run backup:key`. Puts the key that encrypts the backups into .env, once. */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const path = ".env";
const text = existsSync(path) ? readFileSync(path, "utf8") : "";
const print = (line: string) => process.stdout.write(`${line}\n`);

if (/^BACKUP_KEY=\S/m.test(text)) {
  print("There is a key in backend/.env already, and it stays: older backups can only be read with it.");
} else {
  const line = `BACKUP_KEY=${randomBytes(32).toString("hex")}`;
  const added = /^BACKUP_KEY=.*$/m.test(text)
    ? text.replace(/^BACKUP_KEY=.*$/m, line)
    : `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}${line}\n`;
  writeFileSync(path, added, { mode: 0o600 });
  print("A new BACKUP_KEY is in backend/.env. Start the API again to use it.");
  print("Keep a copy of it outside this computer: without it, no backup can ever be read again.");
}
