import type { Response } from "supertest";

/** Does something for several people at the same moment. */
export const atOnce = <T>(count: number, work: (index: number) => PromiseLike<T>) =>
  Promise.all(Array.from({ length: count }, (_, index) => work(index)));

/** How often each answer came back: "ok", or the code of the error. */
export function tally(answers: Response[]) {
  const counts: Record<string, number> = {};
  for (const { status, body } of answers) {
    const answer = status < 300 ? "ok" : (body.error?.code ?? String(status));
    counts[answer] = (counts[answer] ?? 0) + 1;
  }
  return counts;
}

/** The numbers of documents, such as INV-00012, run from 1 without a gap. */
export const hasNoGaps = (numbers: string[]) =>
  numbers
    .map((number) => Number(number.replace(/\D/g, "")))
    .sort((a, b) => a - b)
    .every((number, index) => number === index + 1);
