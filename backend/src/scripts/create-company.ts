/** Run with `npm run company:create`. Asks in the terminal, so no password lands in a file. */
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { newCompanySchema } from "../modules/companies/companies.schema.js";
import { createCompany } from "../modules/companies/companies.service.js";

let hidden = false;
const output = new Writable({
  write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const terminal = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const print = (text: string) => process.stdout.write(`${text}\n`);

async function askHidden(question: string) {
  process.stdout.write(question);
  hidden = true;
  const answer = await terminal.question("");
  hidden = false;
  print("");
  return answer;
}

try {
  const input = newCompanySchema.safeParse({
    companyName: await terminal.question("Company name: "),
    adminName: await terminal.question("Admin's name: "),
    adminEmail: await terminal.question("Admin's email: "),
    adminPassword: await askHidden("Admin's password (at least 10 characters, not shown): "),
  });

  if (!input.success) {
    print(`\nNothing was saved:\n${z.prettifyError(input.error)}`);
    process.exitCode = 1;
  } else {
    const { company, admin } = await createCompany(input.data);
    print(`\nCreated ${company.name}. ${admin.email} can sign in now.`);
  }
} catch (error) {
  if (!(error instanceof AppError)) throw error;
  print(`\nNothing was saved: ${error.message}`);
  process.exitCode = 1;
} finally {
  terminal.close();
  await prisma.$disconnect();
}
