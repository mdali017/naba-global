import { AppError } from "../../lib/errors.js";
import { html } from "../../services/print/html.js";
import { facts, type Print, signatures } from "../../services/print/layout.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { getDelivery } from "./deliveries.service.js";

/** Goes with the goods, so it says nothing about prices. */
export async function printChallan(auth: AuthContext, id: string, print: Print) {
  const challan = await getDelivery(auth, id);
  if (challan.status === "CANCELLED") {
    throw new AppError(409, "WRONG_STATUS", "It was cancelled", { status: challan.status });
  }
  const { say, quantity, count, day } = print;
  const body = html`
${facts([
  [say("Deliver to", "যাকে ডেলিভারি"), html`<span class="strong">${challan.dealer.name}</span>\n${challan.order.deliveryAddress}`],
  [say("Order", "অর্ডার"), challan.order.number],
  [say("Vehicle", "গাড়ি"), challan.vehicle],
  [say("Driver", "চালক"), challan.driver],
  [say("Phone", "ফোন"), challan.contact],
  [say("Note", "নোট"), challan.note],
])}
<table><thead><tr>
  <th>#</th><th>${say("Item", "পণ্য")}</th><th>${say("Code", "কোড")}</th>
  <th class="number">${say("Quantity", "পরিমাণ")}</th><th>${say("Unit", "একক")}</th>
</tr></thead><tbody>
${challan.lines.map(
  (line, index) => html`<tr><td>${count(index + 1)}</td><td>${line.item.name}</td><td>${line.item.sku}</td>
  <td class="number">${quantity(line.quantity)}</td><td>${line.unit.name}</td></tr>`,
)}
</tbody></table>
${signatures([
  say("Prepared by", "প্রস্তুতকারী"),
  say("Driver", "চালক"),
  say("Received in good order", "পণ্য ঠিকঠাক বুঝে পেলাম"),
])}`;
  const page = print.page({
    title: say("Delivery challan", "ডেলিভারি চালান"),
    number: challan.number,
    lines: [day(challan.date)],
    body,
  });
  return { name: challan.number, page };
}
