import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { StringDecoder } from "node:string_decoder";
import { createGunzip, createGzip } from "node:zlib";
import { BackupError } from "./errors.js";

/**
 * A backup is text, line by line, packed with gzip and encrypted with AES-256-GCM:
 * 8 bytes "NABABAK1", 8 bytes that tell which key, 12 random bytes, the content, 16 bytes that
 * prove nothing was changed. It is never in memory as a whole.
 */
const magic = Buffer.from("NABABAK1");
const headSize = 28;
const tagSize = 16;

/** Tells keys apart without telling anything about them. */
const keyMark = (key: Buffer) => createHash("sha256").update(key).digest().subarray(0, 8);

/** Writes the lines and returns the size and the SHA-256 of the file. Never replaces a file. */
export async function writeBackup(path: string, key: Buffer, lines: AsyncIterable<string>) {
  const iv = randomBytes(12);
  const head = Buffer.concat([magic, keyMark(key), iv]);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(head);
  const hash = createHash("sha256");
  let size = 0;

  await pipeline(
    async function* () {
      for await (const line of lines) yield `${line}\n`;
    },
    createGzip(),
    async function* (packed: AsyncIterable<Buffer>) {
      yield head;
      for await (const chunk of packed) yield cipher.update(chunk);
      yield Buffer.concat([cipher.final(), cipher.getAuthTag()]);
    },
    async function* (chunks: AsyncIterable<Buffer>) {
      for await (const chunk of chunks) {
        hash.update(chunk);
        size += chunk.length;
        yield chunk;
      }
    },
    createWriteStream(path, { flags: "wx", mode: 0o600 }),
  );
  return { size, checksum: hash.digest("hex") };
}

/** The SHA-256 of a file as it is now. */
export async function checksumOf(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Which key a file needs, and the numbers to open it with. */
async function openFile(path: string, key: Buffer) {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const head = Buffer.alloc(headSize);
    const tag = Buffer.alloc(tagSize);
    if (size <= headSize + tagSize) throw new BackupError("FILE_CHANGED", "The file is cut off");
    await file.read(head, 0, headSize, 0);
    await file.read(tag, 0, tagSize, size - tagSize);
    if (!head.subarray(0, 8).equals(magic)) {
      throw new BackupError("FILE_CHANGED", "This is not a backup");
    }
    if (!head.subarray(8, 16).equals(keyMark(key))) {
      throw new BackupError("OTHER_KEY", "The file was made with another BACKUP_KEY");
    }
    const decipher = createDecipheriv("aes-256-gcm", key, head.subarray(16))
      .setAAD(head)
      .setAuthTag(tag);
    return { decipher, last: size - tagSize - 1 };
  } finally {
    await file.close();
  }
}

/**
 * The lines of a backup. Whether the file is genuine is only known after the last one, so nothing
 * that was read may be kept before this has come to its end.
 */
export async function* readBackup(path: string, key: Buffer): AsyncGenerator<string> {
  const { decipher, last } = await openFile(path, key);
  const source = createReadStream(path, { start: headSize, end: last });
  const unpacked = createGunzip();
  let failure: unknown;
  const done = pipeline(source, decipher, unpacked).catch((error: unknown) => {
    failure = error;
  });
  const decoder = new StringDecoder("utf8");
  let rest = "";
  try {
    for await (const chunk of unpacked) {
      const parts = (rest + decoder.write(chunk as Buffer)).split("\n");
      rest = parts.pop()!;
      yield* parts;
    }
  } catch (error) {
    failure ??= error;
  } finally {
    source.destroy();
    await done;
  }
  if (failure || rest) throw new BackupError("FILE_CHANGED", `The file is damaged: ${String(failure)}`);
}
