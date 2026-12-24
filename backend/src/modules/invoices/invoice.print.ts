import { AppError } from "../../lib/errors.js";
import { Decimal, moneyText, sum } from "../../lib/money.js";
import { html } from "../../services/print/html.js";
import { facts, type Print, signatures } from "../../services/print/layout.js";
import type { AuthContext } from "../auth/auth.repository.js";
import { getInvoice } from "./invoices.service.js";

/** The commercial invoice, with what is still to be paid on the day it is printed. */
export async function printInvoice(auth: AuthContext, id: string, print: Print) {
  const invoice = await getInvoice(auth, id);
  const { say, amount, money, quantity, percent, count, day } = print;
  const withVat = invoice.lines.some((line) => line.taxCode);
  const withDiscount = Number(invoice.discountAmount) > 0;
  const total = (label: string, value: string, strong = false) =>
    html`<tr class="${strong && "strong"}"><td>${label}</td><td class="number">${value}</td></tr>`;

  const body = html`
${facts([
  [say("Bill to", "ক্রেতা"), html`<span class="strong">${invoice.dealerName}</span>\n${invoice.dealerAddress}`],
  [say("Deliver to", "ডেলিভারির ঠিকানা"), invoice.deliveryAddress],
  [say("Buyer's BIN", "ক্রেতার বিআইএন"), invoice.dealerBin],
  [say("Due on", "পরিশোধের তারিখ"), day(invoice.dueDate)],
  [say("Order", "অর্ডার"), invoice.order.number],
  [say("Delivery challan", "ডেলিভারি চালান"), invoice.delivery.number],
])}
<table><thead><tr>
  <th>#</th><th>${say("Item", "পণ্য")}</th>
  <th class="number">${say("Quantity", "পরিমাণ")}</th>
  <th class="number">${say("Unit price", "একক দাম")}</th>
  ${withDiscount && html`<th class="number">${say("Discount", "ছাড়")}</th>`}
  ${withVat && html`<th class="number">${say("VAT", "ভ্যাট")}</th>`}
  <th class="number">${say("Amount", "টাকা")}</th>
</tr></thead><tbody>
${invoice.lines.map(
  (line, index) => html`<tr>
  <td>${count(index + 1)}</td>
  <td>${line.name}<br><span class="muted">${line.sku}</span></td>
  <td class="number">${quantity(line.quantity)} ${line.unitName}</td>
  <td class="number">${amount(line.unitPrice)}</td>
  ${withDiscount && html`<td class="number">${amount(line.discountAmount)}</td>`}
  ${withVat && html`<td class="number">${amount(line.taxAmount)}<br><span class="muted">${percent(line.taxRate)}</span></td>`}
  <td class="number">${amount(moneyText(new Decimal(line.netAmount).plus(line.taxAmount)))}</td>
</tr>`,
)}
</tbody></table>
<table class="totals"><tbody>
  ${total(say("Price of the goods", "পণ্যের দাম"), money(invoice.grossAmount))}
  ${withDiscount && total(say("Discount", "ছাড়"), `− ${money(invoice.discountAmount)}`)}
  ${withVat && total(invoice.pricesIncludeVat ? say("VAT (inside the price)", "ভ্যাট (দামের মধ্যে)") : say("VAT", "ভ্যাট"), money(invoice.taxAmount))}
  ${Number(invoice.transportCharge) > 0 && total(say("Transport", "পরিবহন"), money(invoice.transportCharge))}
  ${total(say("Total", "মোট"), money(invoice.total), true)}
  ${total(say("Paid, with advances", "পরিশোধ, অগ্রিমসহ"), money(invoice.paid))}
  ${Number(invoice.credited) > 0 && total(say("Goods returned", "পণ্য ফেরত"), money(invoice.credited))}
  ${total(`${say("Still to pay on", "বাকি,")} ${day(print.today)}`, money(invoice.open), true)}
</tbody></table>
${
  print.company.invoiceTerms &&
  html`<section class="box"><h2>${say("Terms", "শর্ত")}</h2><p>${print.company.invoiceTerms}</p></section>`
}
${signatures([say("Received by", "গ্রহীতার স্বাক্ষর"), say("Authorised signature", "অনুমোদিত স্বাক্ষর")])}`;

  const page = print.page({
    title: say("Invoice", "ইনভয়েস"),
    number: invoice.number,
    lines: [day(invoice.date)],
    body,
  });
  return { name: invoice.number, page };
}

/**
 * The VAT invoice on form Mushak 6.3, always in Bangla like the form itself. The layout has to be
 * approved by the company's VAT specialist before it is used.
 */
export async function printMushak(auth: AuthContext, id: string, print: Print) {
  const invoice = await getInvoice(auth, id);
  const { company, amount, quantity, percent, count, day, time } = print;
  if (!company.bin) throw new AppError(409, "BIN_MISSING", "The company has no BIN");
  if (!invoice.lines.some((line) => line.taxCode)) {
    throw new AppError(409, "SWITCHED_OFF", "This invoice has no VAT");
  }
  const totalOf = (pick: (line: (typeof invoice.lines)[number]) => string) =>
    amount(moneyText(sum(invoice.lines.map(pick))));
  const withTax = (line: { netAmount: string; taxAmount: string }) =>
    moneyText(new Decimal(line.netAmount).plus(line.taxAmount));

  const body = html`
<div style="position:relative;text-align:center;margin-bottom:12px">
  <p>গণপ্রজাতন্ত্রী বাংলাদেশ সরকার</p><p>জাতীয় রাজস্ব বোর্ড</p>
  <h1 style="margin-top:4px">কর চালানপত্র</h1>
  <p class="muted">[বিধি ৪০ এর উপ-বিধি (১) এর দফা (গ) ও দফা (চ) দ্রষ্টব্য]</p>
  <p class="box strong" style="position:absolute;top:0;right:0;margin:0">মূসক-৬.৩</p>
</div>
<div style="text-align:center;margin-bottom:12px">
  <p>নিবন্ধিত ব্যক্তির নাম: <span class="strong">${company.name}</span></p>
  <p>নিবন্ধিত ব্যক্তির বিআইএন: <span class="strong">${company.bin}</span></p>
  <p>চালানপত্র ইস্যুর ঠিকানা: ${company.address}</p>
</div>
<div style="display:flex;justify-content:space-between;gap:24px">
  <div>
    <p>ক্রেতার নাম: <span class="strong">${invoice.dealerName}</span></p>
    <p>ক্রেতার বিআইএন: ${invoice.dealerBin ?? "–"}</p>
    <p>ক্রেতার ঠিকানা: ${invoice.dealerAddress ?? "–"}</p>
    <p>সরবরাহের গন্তব্যস্থল: ${invoice.deliveryAddress ?? "–"}</p>
    <p>যানবাহনের প্রকৃতি ও নম্বর: ${invoice.delivery.vehicle ?? "–"}</p>
  </div>
  <div style="white-space:nowrap">
    <p>চালানপত্র নম্বর: <span class="strong">${invoice.number}</span></p>
    <p>ইস্যুর তারিখ: ${day(invoice.date)}</p>
    <p>ইস্যুর সময়: ${time(invoice.createdAt)}</p>
  </div>
</div>
<table><thead><tr>
  <th>ক্রমিক</th><th>পণ্য বা সেবার বর্ণনা (প্রযোজ্য ক্ষেত্রে ব্র্যান্ড নামসহ)</th><th>সরবরাহের একক</th>
  <th class="number">পরিমাণ</th><th>একক মূল্য<br>(টাকায়)</th><th>মোট মূল্য<br>(টাকায়)</th>
  <th>সম্পূরক শুল্কের হার</th><th>সম্পূরক শুল্কের পরিমাণ (টাকায়)</th>
  <th>মূল্য সংযোজন করের হার</th><th>মূল্য সংযোজন করের পরিমাণ (টাকায়)</th>
  <th>সকল প্রকার শুল্ক ও করসহ মূল্য (টাকায়)</th>
</tr><tr>${Array.from({ length: 11 }, (_, index) => html`<th style="text-align:center">(${count(index + 1)})</th>`)}</tr></thead>
<tbody>
${invoice.lines.map(
  (line, index) => html`<tr>
  <td>${count(index + 1)}</td><td>${line.name}<br><span class="muted">${line.sku}</span></td><td>${line.unitName}</td>
  <td class="number">${quantity(line.quantity)}</td>
  <td class="number">${amount(moneyText(new Decimal(line.netAmount).dividedBy(line.quantity)))}</td>
  <td class="number">${amount(line.netAmount)}</td>
  <td class="number">–</td><td class="number">${amount("0")}</td>
  <td class="number">${percent(line.taxRate)}</td><td class="number">${amount(line.taxAmount)}</td>
  <td class="number">${amount(withTax(line))}</td>
</tr>`,
)}
<tr class="strong"><td colspan="5" class="number">সর্বমোট</td>
  <td class="number">${totalOf((line) => line.netAmount)}</td><td></td><td class="number">${amount("0")}</td><td></td>
  <td class="number">${totalOf((line) => line.taxAmount)}</td>
  <td class="number">${totalOf(withTax)}</td></tr>
</tbody></table>
<div style="margin-top:28px;break-inside:avoid">
  <p>প্রতিষ্ঠান কর্তৃপক্ষের দায়িত্বপ্রাপ্ত ব্যক্তির নাম:</p><p>পদবি:</p><p style="margin-top:20px">স্বাক্ষর:</p><p>সিল:</p>
  <p class="muted" style="margin-top:12px">* উৎসে কর্তনযোগ্য সরবরাহের ক্ষেত্রে ফরমটি সমন্বিত কর চালানপত্র ও উৎসে কর কর্তন সনদপত্র হিসেবে বিবেচিত হবে।</p>
</div>`;
  const name = `Mushak-6.3-${invoice.number}`;
  return { name, page: print.page({ title: name, body, isForm: true }) };
}
