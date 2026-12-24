import { AppError } from "../../lib/errors.js";
import { sum } from "../../lib/money.js";
import { html } from "../../services/print/html.js";
import { facts, type Print, signatures } from "../../services/print/layout.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { getReturn } from "./sales-returns.service.js";

export async function printCreditNote(auth: AuthContext, id: string, print: Print) {
  const note = await getReturn(auth, id);
  if (note.status !== "POSTED") {
    throw new AppError(409, "WRONG_STATUS", "Only an approved credit note", { status: note.status });
  }
  const { say, money, quantity, count, day } = print;
  const body = html`
${facts([
  [say("Dealer", "ডিলার"), html`<span class="strong">${note.dealer.name}</span>\n${note.dealer.code}`],
  [say("For invoice", "যে ইনভয়েসের"), note.invoice.number],
  [say("Reason", "কারণ"), note.reason],
])}
<table><thead><tr>
  <th>#</th><th>${say("Item", "পণ্য")}</th><th class="number">${say("Sold", "বিক্রি হয়েছিল")}</th>
  <th class="number">${say("Returned", "ফেরত এসেছে")}</th>
</tr></thead><tbody>
${note.lines.map(
  (line, index) => html`<tr><td>${count(index + 1)}</td>
  <td>${line.item.name}<br><span class="muted">${line.item.sku}</span></td>
  <td class="number">${quantity(line.sold)} ${line.unitName}</td>
  <td class="number">${quantity(returnedQuantity(line.good, line.damaged))} ${line.unitName}</td></tr>`,
)}
</tbody></table>
<table class="totals"><tbody>
  <tr><td>${say("Goods, less discount", "পণ্য, ছাড় বাদে")}</td><td class="number">${money(note.netAmount)}</td></tr>
  ${Number(note.taxAmount) > 0 && html`<tr><td>${say("VAT", "ভ্যাট")}</td><td class="number">${money(note.taxAmount)}</td></tr>`}
  <tr class="strong"><td>${say("Credited", "হিসাবে জমা")}</td><td class="number">${money(note.total)}</td></tr>
</tbody></table>
${signatures([say("Dealer's signature", "ডিলারের স্বাক্ষর"), say("Authorised signature", "অনুমোদিত স্বাক্ষর")])}`;
  const page = print.page({
    title: say("Credit note", "ক্রেডিট নোট"),
    number: note.number,
    lines: [day(note.date)],
    body,
  });
  return { name: note.number, page };
}

const returnedQuantity = (good: string, damaged: string) => sum([good, damaged]).toFixed(4);
