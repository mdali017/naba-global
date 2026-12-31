import { Decimal, moneyText, sum } from "../../lib/money.js";
import { prisma } from "../../lib/prisma.js";
import { html } from "../../services/print/html.js";
import { facts, type Print, signatures } from "../../services/print/layout.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { getOrder } from "./orders.service.js";
import { orderDisplayStatusNames } from "./orders.sheet.js";

/** Printable order / proforma invoice so a dealer copy is available immediately after saving. */
export async function printOrder(auth: AuthContext, id: string, print: Print) {
  const order = await getOrder(auth, id);
  const dealer = await prisma.dealer.findFirstOrThrow({
    where: { companyId: auth.companyId, id: order.dealer.id },
    select: { billingAddress: true, mobile: true },
  });
  const { say, amount, money, quantity, percent, count, day, language } = print;
  const withVat = order.lines.some((line) => Number(line.taxRate) > 0);
  const withDiscount = Number(order.discountAmount) > 0;
  const postedPaid = sum(
    order.payments.filter((payment) => payment.status === "POSTED").map((payment) => payment.amount),
  );
  const pendingCheque = sum(
    order.payments
      .filter((payment) => payment.status === "PENDING_CLEARANCE")
      .map((payment) => payment.amount),
  );
  const due = Decimal.max(new Decimal(order.total).minus(postedPaid), 0);
  const row = (label: string, value: string, strong = false) =>
    html`<tr class="${strong && "strong"}"><td>${label}</td><td class="number">${value}</td></tr>`;

  const body = html`
${facts([
  [say("Bill to", "ক্রেতা"), html`<span class="strong">${order.dealer.name}</span>\n${dealer.billingAddress}`],
  [say("Phone", "ফোন"), dealer.mobile],
  [say("Deliver to", "ডেলিভারির ঠিকানা"), order.deliveryAddress],
  [say("Deliver on", "কবে ডেলিভারি"), order.deliveryDate && day(order.deliveryDate)],
  [say("Status", "অবস্থা"), orderDisplayStatusNames[order.displayStatus][language]],
  [say("Days to pay", "কত দিনে পরিশোধ"), count(order.paymentDays)],
  [say("Note", "নোট"), order.note],
])}
<table><thead><tr>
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
  <td>${line.item.name}<br><span class="muted">${line.item.sku}</span></td>
  <td class="number">${quantity(line.quantity)} ${line.unit.name}</td>
  <td class="number">${amount(line.unitPrice)}</td>
  ${withDiscount && html`<td class="number">${amount(line.discountAmount)}</td>`}
  ${withVat && html`<td class="number">${amount(line.taxAmount)}<br><span class="muted">${percent(line.taxRate)}</span></td>`}
  <td class="number">${amount(moneyText(new Decimal(line.netAmount).plus(line.taxAmount)))}</td>
</tr>`,
)}
</tbody></table>
<table class="totals"><tbody>
  ${row(say("Total amount", "মোট মূল্য"), money(order.grossAmount))}
  ${withDiscount && row(say("Discount", "ছাড়"), `− ${money(order.discountAmount)}`)}
  ${withVat && row(order.pricesIncludeVat ? say("VAT (inside the price)", "ভ্যাট (দামের মধ্যে)") : say("VAT", "ভ্যাট"), money(order.taxAmount))}
  ${Number(order.transportCharge) > 0 && row(say("Transport", "পরিবহন"), money(order.transportCharge))}
  ${row(say("Grand total", "সর্বমোট"), money(order.total), true)}
  ${postedPaid.gt(0) && row(say("Advance / Paid", "অগ্রিম / পরিশোধ"), `− ${money(moneyText(postedPaid))}`)}
  ${postedPaid.gt(0) && row(say("Due amount", "বাকি টাকা"), money(moneyText(due)), true)}
</tbody></table>
${
  pendingCheque.gt(0) &&
  html`<section class="box strong"><p>${say(
    `Cheque received (${money(moneyText(pendingCheque))}). It counts as paid only after the bank clears it.`,
    `চেক গ্রহণ করা হয়েছে (${money(moneyText(pendingCheque))})। ব্যাংক চেকটি ক্লিয়ার করার পরেই বাকি কমবে।`,
  )}</p></section>`
}
${
  order.invoices.length === 0 &&
  html`<p class="muted" style="margin-top:12px">${say(
    "Order invoice for reference. The final tax invoice is issued on delivery.",
    "এটি অর্ডারের প্রাথমিক ইনভয়েস। চূড়ান্ত কর চালান ডেলিভারির সময় ইস্যু হবে।",
  )}</p>`
}
${signatures([
  say("Prepared by", "প্রস্তুতকারী"),
  say("Received by", "গ্রহীতার স্বাক্ষর"),
  say("Authorised signature", "অনুমোদিত স্বাক্ষর"),
])}`;

  const page = print.page({
    title: say("Order invoice", "অর্ডার ইনভয়েস"),
    number: order.number,
    lines: [day(order.date)],
    body,
  });
  return { name: order.number, page };
}
