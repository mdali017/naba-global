import ExcelJS from "exceljs";

/** An Excel file as someone would fill it in. The first row holds the headings. */
export async function makeSheet(rows: ExcelJS.CellValue[][]) {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Data").addRows(rows);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function readRows(content: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(content as unknown as ExcelJS.Buffer);
  const rows: ExcelJS.CellValue[][] = [];
  workbook.worksheets[0]!.eachRow((row) => {
    rows.push((row.values as ExcelJS.CellValue[]).slice(1));
  });
  return rows;
}
