/** Run with `npm run platform-admin:create`. Adds someone who manages companies and plans. */
import { z } from "zod";
import { hashPassword, newPasswordSchema } from "../lib/password.js";
import { isUniqueViolation, prisma } from "../lib/prisma.js";
import { emailSchema } from "../modules/auth/auth.schema.js";
import { writeAudit } from "../services/audit.service.js";
import { openTerminal } from "./terminal.js";

const schema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: newPasswordSchema,
});

const { ask, askHidden, print, close } = openTerminal();

try {
  const input = schema.safeParse({
    name: await ask("Name: "),
    email: await ask("Email (not one that is used in a company): "),
    password: await askHidden("Password (at least 10 characters, not shown): "),
  });

  if (!input.success) {
    print(`\nNothing was saved:\n${z.prettifyError(input.error)}`);
    process.exitCode = 1;
  } else {
    const { name, email, password } = input.data;
    const passwordHash = await hashPassword(password);
    await prisma.$transaction(async (tx) => {
      const { id } = await tx.user.create({
        data: { name, email, passwordHash, isPlatformAdmin: true },
        select: { id: true },
      });
      await writeAudit(tx, { action: "platform.admin", targetType: "user", targetId: id });
    });
    print(`\n${email} can sign in to the platform now.`);
  }
} catch (error) {
  if (!isUniqueViolation(error)) throw error;
  print("\nNothing was saved: This email already has an account");
  process.exitCode = 1;
} finally {
  close();
  await prisma.$disconnect();
}
