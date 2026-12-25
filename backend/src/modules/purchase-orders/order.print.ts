import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { prisma } from "../../lib/prisma.js";
import { html } from "../../services/print/html.js";
import { facts, type Print, signatures } from "../../services/print/layout.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { getOrder } from "./purchase-orders.service.js";

/** Nobody should send an order to a supplier that was not approved, or was called off. */
const notForSuppliers = ["DRAFT", "PENDING", "CANCELLED"];

/** What the supplier gets. For users who may not see costs it only says what was ordered. */
export async function printOrder(auth: AuthContext, id: string, print: Print) {
  const order = await getOrder(auth, id);
  if (notForSuppliers.includes(order.status)) {
    throw new AppError(409, "WRONG_STATUS", "It is not approved", { status: order.status });
  }
  const supplier = await prisma.supplier.findFirstOrThrow({
    where: { companyId: auth.companyId, id: order.supplier.id },
    select: { address: true, contactPerson: true, mobile: true, bin: true },
  });
  const { say, amount, price, money, quantity, percent, count, day } = print;
  const { total } = order;
  const discount = sum(order.lines.map((line) => line.discount ?? 0));
  const withDiscount = discount.gt(0);
  const withVat = Number(order.taxAmount ?? 0) > 0;
  const row = (label: string, value: string, strong = false) =>
    html`<tr class="${strong && "strong"}"><td>${label}</td><td class="number">${value}</td></tr>`;

  const body = html`
${facts([
  [say("Supplier", "সরবরাহকারী"), html`<span class="strong">${order.supplier.name}</span>\n${supplier.address}`],
  [say("Contact person", "যোগাযোগের ব্যক্তি"), supplier.contactPerson],
  [say("Phone", "ফোন"), supplier.mobile],
  [say("Supplier's BIN", "সরবরাহকারীর বিআইএন"), supplier.bin],
  [say("Delivery date", "ডেলিভারির তারিখ"), order.expectedDate && day(order.expectedDate)],
  [say("Note", "নোট"), order.note],
])}
<table><thead><tr>
  <th>#</th><th>${say("Item", "পণ্য")}</th>
  <th class="number">${say("Quantity", "পরিমাণ")}</th>
  ${total && html`<th class="number">${say("Unit price", "একক দাম")}</th>`}
  ${withDiscount && html`<th class="number">${say("Discount", "ছাড়")}</th>`}
  ${withVat && html`<th class="number">${say("VAT", "ভ্যাট")}</th>`}
  ${total && html`<th class="number">${say("Amount", "টাকা")}</th>`}
</tr></thead><tbody>
${order.lines.map(
  (line, index) => html`<tr>
  <td>${count(index + 1)}</td>
  <td>${line.item.name}<br><span class="muted">${line.item.sku}</span></td>
  <td class="number">${quantity(line.quantity)} ${line.unit.name}</td>
  ${total && html`<td class="number">${price(line.unitCost!)}</td>`}
  ${withDiscount && html`<td class="number">${amount(line.discount!)}</td>`}
  ${withVat && html`<td class="number">${amount(line.taxAmount!)}<br><span class="muted">${percent(line.taxRate!)}</span></td>`}
  ${total && html`<td class="number">${amount(moneyText(new Decimal(line.netAmount!).plus(line.taxAmount!)))}</td>`}
</tr>`,
)}
</tbody></table>
${
  total &&
  html`<table class="totals"><tbody>
  ${row(say("Price of the goods", "পণ্যের দাম"), money(moneyText(discount.plus(order.netAmount!))))}
  ${withDiscount && row(say("Discount", "ছাড়"), `− ${money(moneyText(discount))}`)}
  ${withVat && row(say("VAT", "ভ্যাট"), money(order.taxAmount!))}
  ${Number(order.landedCost) > 0 && row(say("Transport and other costs", "পরিবহন ও অন্যান্য খরচ"), money(order.landedCost!))}
  ${row(say("Total", "মোট"), money(total), true)}
</tbody></table>`
}
${signatures([
  say("Prepared by", "প্রস্তুতকারী"),
  say("Approved by", "অনুমোদনকারী"),
  say("Accepted by the supplier", "সরবরাহকারীর স্বাক্ষর"),
])}`;

  const page = print.page({
    title: say("Purchase order", "ক্রয় আদেশ"),
    number: order.number,
    lines: [day(order.date)],
    body,
  });
  return { name: order.number, page };
}
