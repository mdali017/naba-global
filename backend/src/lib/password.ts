import { argon2, type Argon2Parameters, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";

const argon2id = (parameters: Argon2Parameters) => promisify(argon2)("argon2id", parameters);

/** OWASP's recommended minimum for Argon2id: 19 MiB of memory, 2 passes, 1 lane. */
const cost = { memory: 19_456, passes: 2, parallelism: 1 };
const format = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w+/]+)\$([\w+/]+)$/;

export const newPasswordSchema = z.string().min(10).max(128);

const encode = (bytes: Buffer) => bytes.toString("base64").replaceAll("=", "");

/** The standard text format, which carries the cost so it can be raised later. */
export async function hashPassword(password: string) {
  const nonce = randomBytes(16);
  const hash = await argon2id({ message: password, nonce, tagLength: 32, ...cost });
  const { memory, passes, parallelism } = cost;
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${encode(nonce)}$${encode(hash)}`;
}

async function matches(password: string, stored: string) {
  const [, memory, passes, parallelism, nonce, hash] = format.exec(stored) ?? [];
  if (!nonce || !hash) throw new Error("Stored password hash is not in a known format");

  const expected = Buffer.from(hash, "base64");
  const actual = await argon2id({
    message: password,
    nonce: Buffer.from(nonce, "base64"),
    tagLength: expected.length,
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
  });
  return timingSafeEqual(actual, expected);
}

let unusableHash: Promise<string> | undefined;

/** Without a stored hash it still does the work, so timing does not reveal which accounts exist. */
export async function verifyPassword(password: string, stored: string | undefined) {
  unusableHash ??= hashPassword("no account uses this password");
  const correct = await matches(password, stored ?? (await unusableHash));
  return correct && stored !== undefined;
}
