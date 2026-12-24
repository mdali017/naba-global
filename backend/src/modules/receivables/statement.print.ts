import type { Language, SheetColumn } from "../../services/spreadsheet.service.js";
import { html } from "../../services/print/html.js";
import { facts, type Print } from "../../services/print/layout.js";
import type { Statement } from "./statement.service.js";

const types: Record<string, Record<Language, string>> = {
  dealer: { en: "Opening balance", bn: "শুরুর ব্যালেন্স" },
  invoice: { en: "Invoice", bn: "ইনভয়েস" },
  creditNote: { en: "Credit note", bn: "ক্রেডিট নোট" },
  receipt: { en: "Payment", bn: "পেমেন্ট" },
  commission: { en: "Commission", bn: "কমিশন" },
  dealerRefund: { en: "Money given back", bn: "টাকা ফেরত" },
};

const nameOf = (row: Statement["rows"][number], language: Language) => {
  const name = types[row.type]?.[language] ?? row.type;
  return row.isReversal ? `${name} (${language === "bn" ? "রিভার্স" : "reversed"})` : name;
};

export function printStatement(statement: Statement, print: Print) {
  const { say, amount, money, day, language } = print;
  const isAdvance = statement.closing.startsWith("-");
  const row = (label: string, value: string) =>
    html`<tr class="strong"><td colspan="5">${label}</td><td class="number">${amount(value)}</td></tr>`;
  const body = html`
${facts([
  [say("Dealer", "ডিলার"), html`<span class="strong">${statement.dealer.name}</span>\n${statement.dealer.code}`],
  [say("Address", "ঠিকানা"), statement.dealer.billingAddress],
  [
    isAdvance ? say("Advance with us", "আমাদের কাছে অগ্রিম") : say("To pay", "মোট বকেয়া"),
    html`<span class="strong" style="font-size:15px">${money(statement.closing.replace("-", ""))}</span>`,
  ],
])}
<table><thead><tr>
  <th>${say("Date", "তারিখ")}</th><th>${say("What", "বিবরণ")}</th><th>${say("Number", "নম্বর")}</th>
  <th class="number">${say("Added", "যোগ")}</th><th class="number">${say("Paid or credited", "পরিশোধ বা জমা")}</th>
  <th class="number">${say("Balance", "ব্যালেন্স")}</th>
</tr></thead><tbody>
${row(`${say("Balance before", "আগের ব্যালেন্স,")} ${day(statement.from)}`, statement.opening)}
${statement.rows.map(
  (entry) => html`<tr><td>${day(entry.date)}</td>
  <td>${nameOf(entry, language)}${entry.note && html`<br><span class="muted">${entry.note}</span>`}</td>
  <td>${entry.number}</td>
  <td class="number">${Number(entry.debit) > 0 && amount(entry.debit)}</td>
  <td class="number">${Number(entry.credit) > 0 && amount(entry.credit)}</td>
  <td class="number">${amount(entry.balance)}</td></tr>`,
)}
<tr class="strong"><td colspan="3">${say("Total", "মোট")}</td><td class="number">${amount(statement.debit)}</td>
  <td class="number">${amount(statement.credit)}</td><td class="number">${amount(statement.closing)}</td></tr>
</tbody></table>
<p class="muted">${say(
    "A balance below zero is an advance. Cheques count after the bank has cleared them.",
    "শূন্যের নিচের ব্যালেন্স মানে অগ্রিম। ব্যাংক ক্লিয়ার করার পরে চেক হিসাবে ধরা হয়।",
  )}</p>`;
  return print.page({
    title: say("Dealer statement", "ডিলার স্টেটমেন্ট"),
    number: statement.dealer.name,
    lines: [`${day(statement.from)} – ${day(statement.to)}`],
    body,
  });
}

/** The statement as rows of a sheet, with the balance before and after. */
export function statementRows(statement: Statement, language: Language) {
  const edge = (date: string, name: string, balance: string) => ({
    date,
    name,
    number: null,
    note: null,
    debit: null,
    credit: null,
    balance,
  });
  const say = (en: string, bn: string) => (language === "bn" ? bn : en);
  return [
    edge(statement.from, say("Balance before", "আগের ব্যালেন্স"), statement.opening),
    ...statement.rows.map((row) => ({ ...row, name: nameOf(row, language) })),
    edge(statement.to, say("Balance after", "শেষের ব্যালেন্স"), statement.closing),
  ];
}

export const statementColumns: SheetColumn<ReturnType<typeof statementRows>[number]>[] = [
  { header: { en: "Date", bn: "তারিখ" }, value: (row) => row.date },
  { header: { en: "What", bn: "বিবরণ" }, width: 28, value: (row) => row.name },
  { header: { en: "Number", bn: "নম্বর" }, value: (row) => row.number },
  { header: { en: "Note", bn: "নোট" }, width: 32, value: (row) => row.note },
  { header: { en: "Added", bn: "যোগ" }, format: "money", value: (row) => row.debit },
  {
    header: { en: "Paid or credited", bn: "পরিশোধ বা জমা" },
    format: "money",
    value: (row) => row.credit,
  },
  { header: { en: "Balance", bn: "ব্যালেন্স" }, format: "money", value: (row) => row.balance },
];
