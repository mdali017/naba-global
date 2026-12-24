import { findCodes } from "../../services/code.service.js";
import type { ImportDefinition } from "../../services/import.service.js";
import type { SheetColumn } from "../../services/spreadsheet.service.js";
import { type EmployeeInput, employeeSchema } from "./employees.schema.js";
import { insertEmployees, type listEmployees } from "./employees.service.js";

type Row = Awaited<ReturnType<typeof listEmployees>>["data"][number];

const headers = {
  code: { en: "Code", bn: "কোড" },
  name: { en: "Name", bn: "নাম" },
  designation: { en: "Designation", bn: "পদবি" },
  department: { en: "Department", bn: "বিভাগ" },
  mobile: { en: "Mobile", bn: "মোবাইল" },
  email: { en: "Email", bn: "ইমেইল" },
  address: { en: "Address", bn: "ঠিকানা" },
  joiningDate: { en: "Joining date", bn: "যোগদানের তারিখ" },
};

export const employeeColumns: SheetColumn<Row>[] = [
  { header: headers.code, value: (row) => row.code },
  { header: headers.name, width: 28, value: (row) => row.name },
  { header: headers.designation, value: (row) => row.designation?.name },
  { header: headers.department, value: (row) => row.department?.name },
  { header: headers.mobile, value: (row) => row.mobile },
  { header: headers.email, width: 26, value: (row) => row.email },
  { header: headers.address, width: 32, value: (row) => row.address },
  { header: headers.joiningDate, value: (row) => row.joiningDate },
];

export const employeeImport: ImportDefinition<EmployeeInput> = {
  name: "employees",
  action: "employee.import",
  permission: "employees.create",
  columns: [
    { key: "code", header: headers.code, required: true, example: "E-0101" },
    { key: "name", header: headers.name, required: true, example: "Example Person" },
    { key: "designation", header: headers.designation, example: "Sales Officer" },
    { key: "department", header: headers.department, example: "Sales" },
    { key: "mobile", header: headers.mobile, example: "01700000000" },
    { key: "email", header: headers.email, example: "person@example.com" },
    { key: "address", header: headers.address, example: "" },
    { key: "joiningDate", header: headers.joiningDate, example: "2026-01-15" },
  ],
  keyColumn: "code",
  masters: { designation: "DESIGNATION", department: "DEPARTMENT" },
  toInput: (values, ids) => ({
    ...values,
    designationId: ids.designation,
    departmentId: ids.department,
  }),
  schema: employeeSchema,
  findExisting: (db, companyId, keys) => findCodes(db, companyId, "employee", keys),
  create: async (db, auth, inputs) => {
    await insertEmployees(db, auth.companyId, inputs);
  },
};
