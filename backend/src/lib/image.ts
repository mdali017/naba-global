import express from "express";
import { AppError } from "./errors.js";

const starts = (content: Buffer, text: string, at = 0) =>
  content.subarray(at, at + text.length).toString("latin1") === text;

/** What the file really is, whatever the browser called it. SVG is left out: it can hold scripts. */
const imageTypes = [
  { type: "image/png", matches: (content: Buffer) => starts(content, "\x89PNG\r\n\x1a\n") },
  { type: "image/jpeg", matches: (content: Buffer) => starts(content, "\xff\xd8\xff") },
  {
    type: "image/webp",
    matches: (content: Buffer) => starts(content, "RIFF") && starts(content, "WEBP", 8),
  },
];

/** Reads a picture or PDF of at most 3 MB into req.body. */
export const attachmentBody = express.raw({ type: () => true, limit: "3mb" });

export function readAttachment(body: unknown) {
  if (Buffer.isBuffer(body) && starts(body, "%PDF-")) {
    return { content: body, contentType: "application/pdf" };
  }
  return readImage(body);
}

/** Reads an uploaded picture of at most 1 MB into req.body. */
export const imageBody = express.raw({ type: () => true, limit: "1mb" });

export function readImage(body: unknown) {
  const content = Buffer.isBuffer(body) ? body : Buffer.alloc(0);
  const type = imageTypes.find((image) => image.matches(content))?.type;
  if (!type) throw new AppError(415, "FILE_NOT_ALLOWED", "Only PNG, JPEG and WebP pictures");
  return { content, contentType: type };
}
