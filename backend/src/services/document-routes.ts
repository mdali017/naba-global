import type { RequestHandler, Router } from "express";
import type { ZodType } from "zod";
import type { Permission } from "../config/permissions.js";
import { reasonSchema } from "../lib/schemas.js";
import { currentAuth, requirePermission } from "../middlewares/authenticate.js";
import { validateBody } from "../middlewares/validate-body.js";
import { validateId } from "../middlewares/validate-params.js";
import { validateQuery } from "../middlewares/validate-query.js";
import type { AuthContext } from "../modules/auth/auth.repository.js";
import { type RequestMeta, requestMeta } from "./audit.service.js";

type ById = RequestHandler<{ id: string }>;

type Basics<Query, New, Input> = {
  permissions: { view: Permission; create: Permission };
  schemas: { list: ZodType<Query>; create: ZodType<New>; update: ZodType<Input> };
  list: (auth: AuthContext, query: Query) => Promise<{ data: unknown; meta: unknown }>;
  get: (auth: AuthContext, id: string) => Promise<unknown>;
  create: (auth: AuthContext, input: New, meta: RequestMeta) => Promise<unknown>;
  update: (auth: AuthContext, id: string, input: Input, meta: RequestMeta) => Promise<void>;
};

/** List, show, create and change: the same for every kind of document. */
export function addDocumentRoutes<Query, New, Input>(router: Router, basics: Basics<Query, New, Input>) {
  const { permissions, schemas } = basics;
  const view = requirePermission(permissions.view);
  const change = requirePermission(permissions.create);

  router.get("/", view, validateQuery(schemas.list), async (req, res) => {
    // validateQuery has already replaced the raw text values.
    res.json(await basics.list(currentAuth(req), req.query as unknown as Query));
  });
  router.post("/", change, validateBody(schemas.create), async (req, res) => {
    const data = await basics.create(currentAuth(req), req.body as New, requestMeta(req));
    res.status(201).json({ data });
  });
  const show: ById = async (req, res) => {
    res.json({ data: await basics.get(currentAuth(req), req.params.id) });
  };
  const update: ById = async (req, res) => {
    await basics.update(currentAuth(req), req.params.id, req.body as Input, requestMeta(req));
    res.status(204).end();
  };
  router.get("/:id", view, validateId, show);
  router.patch("/:id", change, validateId, validateBody(schemas.update), update);
}

/** An action such as POST /:id/post. */
export function addAction<Body>(
  router: Router,
  path: string,
  permission: Permission,
  act: (auth: AuthContext, id: string, meta: RequestMeta, body: Body) => Promise<void>,
  schema?: ZodType<Body>,
) {
  const handler: ById = async (req, res) => {
    await act(currentAuth(req), req.params.id, requestMeta(req), req.body as Body);
    res.status(204).end();
  };
  const check = schema ? [validateBody(schema)] : [];
  router.post(`/:id/${path}`, requirePermission(permission), validateId, ...check, handler);
}

/** An action that has to be explained, such as a reversal. */
export const addReasonAction = (
  router: Router,
  path: string,
  permission: Permission,
  act: (auth: AuthContext, id: string, reason: string, meta: RequestMeta) => Promise<void>,
) =>
  addAction<{ reason: string }>(
    router,
    path,
    permission,
    (auth, id, meta, { reason }) => act(auth, id, reason, meta),
    reasonSchema,
  );
