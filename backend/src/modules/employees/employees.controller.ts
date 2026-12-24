import type { RequestHandler } from "express";
import { readImage } from "../../lib/image.js";
import { maxExportRows } from "../../lib/pagination.js";
import { currentAuth } from "../../middlewares/authenticate.js";
import { requestMeta } from "../../services/audit.service.js";
import { exportList } from "../../services/export.service.js";
import { sendFile } from "../../services/file.service.js";
import { findFreeUsers } from "./employees.repository.js";
import type { EmployeeInput, ListEmployeesQuery } from "./employees.schema.js";
import * as employeesService from "./employees.service.js";
import { employeeColumns } from "./employees.sheet.js";

type ById<Body = unknown> = RequestHandler<{ id: string }, unknown, Body>;
type NewBody = RequestHandler<Record<string, string>, unknown, EmployeeInput>;

export const listEmployees: RequestHandler = async (req, res) => {
  const query = req.query as unknown as ListEmployeesQuery;
  res.json(await employeesService.listEmployees(currentAuth(req), query));
};

export const exportEmployees: RequestHandler = async (req, res) => {
  const query = req.query as unknown as ListEmployeesQuery;
  const page = { skip: 0, take: maxExportRows };
  const { data } = await employeesService.listEmployees(currentAuth(req), query, page);
  await exportList(req, res, {
    name: "employees",
    title: { en: "Employees", bn: "কর্মচারী" },
    language: query.language,
    columns: employeeColumns,
    rows: data,
  });
};

export const listFreeUsers: RequestHandler = async (req, res) => {
  res.json({ data: await findFreeUsers(currentAuth(req).companyId) });
};

export const getEmployee: ById = async (req, res) => {
  res.json({ data: await employeesService.getEmployee(currentAuth(req), req.params.id) });
};

export const createEmployee: NewBody = async (req, res) => {
  const data = await employeesService.createEmployee(currentAuth(req), req.body, requestMeta(req));
  res.status(201).json({ data });
};

export const updateEmployee: ById<EmployeeInput> = async (req, res) => {
  const auth = currentAuth(req);
  await employeesService.updateEmployee(auth, req.params.id, req.body, requestMeta(req));
  res.status(204).end();
};

export const deleteEmployee: ById = async (req, res) => {
  await employeesService.deleteEmployee(currentAuth(req), req.params.id, requestMeta(req));
  res.status(204).end();
};

export const getPhoto: ById = async (req, res) => {
  const auth = currentAuth(req);
  const { photoId } = await employeesService.getEmployee(auth, req.params.id);
  await sendFile(res, auth.companyId, photoId);
};

export const uploadPhoto: ById = async (req, res) => {
  const image = readImage(req.body);
  await employeesService.replacePhoto(currentAuth(req), req.params.id, image, requestMeta(req));
  res.status(204).end();
};

export const deletePhoto: ById = async (req, res) => {
  await employeesService.replacePhoto(currentAuth(req), req.params.id, null, requestMeta(req));
  res.status(204).end();
};
