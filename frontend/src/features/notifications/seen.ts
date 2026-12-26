import { useSyncExternalStore } from "react";
import type { Notice } from "./api";

/** How much of each notice someone has seen, such as 3 orders waiting for approval. */
export type Seen = Partial<Record<Notice["key"], number>>;

/** The notices with something that was not there the last time. */
export const unseenOf = (notices: Notice[], seen: Seen) =>
  notices.filter(({ key, count }) => count > (seen[key] ?? 0));

export const allSeen = (notices: Notice[]): Seen =>
  Object.fromEntries(notices.map(({ key, count }) => [key, count]));

/** Forgets what is done in the meantime, so the next one of that kind is new again. */
export const stillSeen = (notices: Notice[], seen: Seen): Seen =>
  Object.fromEntries(
    notices
      .filter(({ key }) => seen[key] !== undefined)
      .map(({ key, count }) => [key, Math.min(count, seen[key]!)]),
  );

function parse(text: string): Seen {
  try {
    return JSON.parse(text) as Seen;
  } catch {
    return {};
  }
}

const nothing = "{}";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab of the same browser.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Kept in this browser. `owner` keeps the users and companies of a shared computer apart. */
export function useSeen(owner: string) {
  const name = `naba_seen_notices:${owner}`;
  const text = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(name) ?? nothing,
    () => nothing,
  );

  function remember(seen: Seen) {
    const next = JSON.stringify(seen);
    if (next === (localStorage.getItem(name) ?? nothing)) return;
    localStorage.setItem(name, next);
    for (const listener of listeners) listener();
  }

  return [parse(text), remember] as const;
}
