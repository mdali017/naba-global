import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

/** Asks questions in the terminal, so no password lands in a file or in the command history. */
export function openTerminal() {
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const terminal = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
  const print = (text: string) => process.stdout.write(`${text}\n`);

  return {
    print,
    ask: (question: string) => terminal.question(question),
    async askHidden(question: string) {
      process.stdout.write(question);
      hidden = true;
      const answer = await terminal.question("");
      hidden = false;
      print("");
      return answer;
    },
    close: () => terminal.close(),
  };
}
