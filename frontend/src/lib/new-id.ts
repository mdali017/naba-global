import { useState } from "react";

/** A random UUID, also on a page without HTTPS, where crypto.randomUUID is missing. */
function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/**
 * The id of a document that is being written. It stays the same however often "Save" is pressed,
 * so a lost answer or a double click never makes a second document.
 */
export function useNewId() {
  const [id] = useState(newId);
  return id;
}
