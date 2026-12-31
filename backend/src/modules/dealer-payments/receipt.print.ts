import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, quantityText, sum } from "../../lib/money.js";
import { prisma } from "../../lib/prisma.js";
import { html } from "../../services/print/html.js";
import { facts, type Print, signatures } from "../../services/print/layout.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { getPayment } from "./dealer-payments.service.js";
import { methodNames } from "./dealer-payments.sheet.js";

/** Payment invoice for received money. A cheque that waits says so clearly. */
export async function printReceipt(auth: AuthContext, id: string, print: Print) {
  const payment = await getPayment(auth, id);
  if (payment.status !== "POSTED" && payment.status !== "PENDING_CLEARANCE") {
    throw new AppError(409, "WRONG_STATUS", "Not received", { status: payment.status });
  }
  const { say, amount, money, quantity, percent, count, day, language } = print;
  const orderNumber = payment.note?.startsWith("Order ") ? payment.note.slice(6).trim() : null;
  const order = orderNumber
    ? await prisma.salesOrder.findFirst({
        where: { companyId: auth.companyId, dealerId: payment.dealer.id, number: orderNumber },
        select: {
          id: true,
          number: true,
          grossAmount: true,
          discountAmount: true,
          taxAmount: true,
          pricesIncludeVat: true,
          transportCharge: true,
          total: true,
          lines: {
            select: {
              quantity: true,
              unitPrice: true,
              discountAmount: true,
              netAmount: true,
              taxRate: true,
              taxAmount: true,
              unit: { select: { name: true } },
              item: { select: { name: true } },
            },
            orderBy: { position: "asc" },
          },
        },
      })
    : null;
  const earlierPaid = order
    ? sum(
        (
          await prisma.dealerPayment.findMany({
            where: {
              companyId: auth.companyId,
              dealerId: payment.dealer.id,
              note: `Order ${order.number}`,
              status: "POSTED",
              number: { lt: payment.number },
            },
            select: { amount: true },
          })
        ).map((row) => row.amount),
      )
    : new Decimal(0);
  const orderTotal = order ? new Decimal(order.total) : null;
  const thisAmount = new Decimal(payment.amount);
  const remaining = orderTotal
    ? Decimal.max(
        orderTotal.minus(earlierPaid).minus(payment.status === "POSTED" ? thisAmount : 0),
        0,
      )
    : null;
  const withDiscount = Boolean(order && new Decimal(order.discountAmount).gt(0));
  const withVat = Boolean(order && order.lines.some((line) => Number(line.taxRate) > 0));
  const withTransport = Boolean(order && new Decimal(order.transportCharge).gt(0));
  const row = (label: string, value: string, strong = false) =>
    html`<tr class="${strong && "strong"}"><td>${label}</td><td class="number">${value}</td></tr>`;

  const body = html`
${facts([
  [say("Received from", "যার কাছ থেকে"), html`<span class="strong">${payment.dealer.name}</span>\n${payment.dealer.code}`],
  [say("Order", "অর্ডার"), order?.number],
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
  order && orderTotal && remaining
    ? html`<table><thead><tr>
  <th>#</th><th>${say("Product", "পণ্য")}</th>
  <th class="number">${say("Quantity", "পরিমাণ")}</th>
  <th class="number">${say("Unit price", "একক দাম")}</th>
  ${withDiscount && html`<th class="number">${say("Discount", "ছাড়")}</th>`}
  ${withVat && html`<th class="number">${say("VAT", "ভ্যাট")}</th>`}
  <th class="number">${say("Amount", "টাকা")}</th>
</tr></thead><tbody>
${order.lines.map(
  (line, index) => html`<tr>
  <td>${count(index + 1)}</td>
  <td>${line.item.name}</td>
  <td class="number">${quantity(quantityText(line.quantity))} ${line.unit.name}</td>
  <td class="number">${amount(moneyText(line.unitPrice))}</td>
  ${withDiscount && html`<td class="number">${amount(moneyText(line.discountAmount))}</td>`}
  ${withVat && html`<td class="number">${amount(moneyText(line.taxAmount))}<br><span class="muted">${percent(moneyText(line.taxRate))}</span></td>`}
  <td class="number">${amount(moneyText(new Decimal(line.netAmount).plus(line.taxAmount)))}</td>
</tr>`,
)}
</tbody></table>
<table class="totals" style="width:52%"><tbody>
  ${(withDiscount || withVat || withTransport) && row(say("Total amount", "মোট মূল্য"), money(moneyText(order.grossAmount)))}
  ${withDiscount && row(say("Discount", "ছাড়"), `− ${money(moneyText(order.discountAmount))}`)}
  ${withVat && row(order.pricesIncludeVat ? say("VAT (inside the price)", "ভ্যাট (দামের মধ্যে)") : say("VAT", "ভ্যাট"), money(moneyText(order.taxAmount)))}
  ${withTransport && row(say("Transport", "পরিবহন"), money(moneyText(order.transportCharge)))}
  ${row(say("Order total", "অর্ডারের মোট"), money(moneyText(orderTotal)), true)}
  ${earlierPaid.gt(0) && row(say("Previous payments", "পূর্বের পরিশোধ"), `− ${money(moneyText(earlierPaid))}`)}
  ${row(
    payment.status === "POSTED"
      ? say("This payment", "এই পেমেন্ট")
      : say("Cheque amount (pending)", "চেকের টাকা (ক্লিয়ারিং বাকি)"),
    payment.status === "POSTED" ? `− ${money(payment.amount)}` : money(payment.amount),
    true,
  )}
  ${row(say("Remaining due", "অবশিষ্ট বাকি"), money(moneyText(remaining)), true)}
</tbody></table>
<p class="muted" style="margin-top:12px">${say(
        "Payment invoice for reference. The final tax invoice is issued on delivery.",
        "এটি পেমেন্টের ইনভয়েস। চূড়ান্ত কর চালান ডেলিভারির সময় ইস্যু হবে।",
      )}</p>`
    : payment.status === "POSTED" &&
      html`<table><thead><tr><th>${say("Used for", "যে হিসাবে গেছে")}</th><th class="number">${say("Amount", "টাকা")}</th></tr></thead><tbody>
  ${payment.allocations.map(
    (entry) => html`<tr><td>${entry.number ?? say("Earlier balance", "আগের বকেয়া")}</td><td class="number">${money(entry.amount)}</td></tr>`,
  )}
  ${Number(payment.advance) > 0 && html`<tr><td>${say("Advance", "অগ্রিম")}</td><td class="number">${money(payment.advance)}</td></tr>`}
  </tbody></table>`
}
${signatures([say("Paid by", "প্রদানকারী"), say("Received by", "গ্রহণকারী")])}`;
  const page = print.page({
    title: say("Payment invoice", "পেমেন্ট ইনভয়েস"),
    number: payment.number,
    lines: [day(payment.date)],
    body,
  });
  return { name: payment.number, page };
}
