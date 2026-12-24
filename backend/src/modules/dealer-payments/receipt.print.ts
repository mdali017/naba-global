import { AppError } from "../../lib/errors.js";
import { html } from "../../services/print/html.js";
import { facts, type Print, signatures } from "../../services/print/layout.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { getPayment } from "./dealer-payments.service.js";
import { methodNames } from "./dealer-payments.sheet.js";

/** Only for money that accounts has checked. A cheque that waits says so. */
export async function printReceipt(auth: AuthContext, id: string, print: Print) {
  const payment = await getPayment(auth, id);
  if (payment.status !== "POSTED" && payment.status !== "PENDING_CLEARANCE") {
    throw new AppError(409, "WRONG_STATUS", "Not received", { status: payment.status });
  }
  const { say, money, day, language } = print;
  const body = html`
${facts([
  [say("Received from", "যার কাছ থেকে"), html`<span class="strong">${payment.dealer.name}</span>\n${payment.dealer.code}`],
  [say("Amount", "টাকা"), html`<span class="strong" style="font-size:15px">${money(payment.amount)}</span>`],
  [say("Method", "মাধ্যম"), methodNames[payment.method][language]],
  [payment.method === "CHEQUE" ? say("Cheque number", "চেক নম্বর") : say("Reference", "রেফারেন্স"), payment.reference],
  [say("Bank", "ব্যাংক"), payment.bankName],
  [say("Cheque date", "চেকের তারিখ"), payment.chequeDate && day(payment.chequeDate)],
  [say("Collected by", "আদায় করেছেন"), payment.collector?.name],
])}
${
  payment.status === "PENDING_CLEARANCE" &&
  html`<section class="box strong"><p>${say(
    "This cheque counts as paid only after the bank has cleared it.",
    "ব্যাংক চেকটি ক্লিয়ার করার পরেই এই টাকা পরিশোধ বলে ধরা হবে।",
  )}</p></section>`
}
${
  payment.status === "POSTED" &&
  html`<table><thead><tr><th>${say("Used for", "যে হিসাবে গেছে")}</th><th class="number">${say("Amount", "টাকা")}</th></tr></thead><tbody>
  ${payment.allocations.map(
    (entry) => html`<tr><td>${entry.number ?? say("Earlier balance", "আগের বকেয়া")}</td><td class="number">${money(entry.amount)}</td></tr>`,
  )}
  ${Number(payment.advance) > 0 && html`<tr><td>${say("Advance", "অগ্রিম")}</td><td class="number">${money(payment.advance)}</td></tr>`}
  </tbody></table>`
}
${signatures([say("Paid by", "প্রদানকারী"), say("Received by", "গ্রহণকারী")])}`;
  const page = print.page({
    title: say("Money receipt", "টাকার রসিদ"),
    number: payment.number,
    lines: [day(payment.date)],
    body,
  });
  return { name: payment.number, page };
}
