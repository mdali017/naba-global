/** Run with `npm run company:create`. */
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";
import { newCompanySchema } from "../modules/companies/companies.schema.js";
import { createCompany } from "../modules/companies/companies.service.js";
import { openTerminal } from "./terminal.js";

const { ask, askHidden, print, close } = openTerminal();

try {
  const input = newCompanySchema.required().safeParse({
    companyName: await ask("Company name: "),
    adminName: await ask("Admin's name: "),
    adminEmail: await ask("Admin's email: "),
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
  close();
  await prisma.$disconnect();
}
