import { Router } from "express";

type Handler = { route?: { path: string; stack: { method?: string }[] }; handle?: unknown };
type AnyRouter = { stack: Handler[] };

/**
 * Express does not remember where a router was mounted. This writes it down, so tests can walk
 * through every address of the API, including the ones that are added later. Call it before the
 * routes are imported.
 */
export function rememberRoutes() {
  const mounts = new Map<unknown, string>();
  const prototype = Router.prototype as { use: (...args: unknown[]) => unknown };
  const use = prototype.use;
  prototype.use = function remember(...args) {
    if (typeof args[0] === "string") mounts.set(args.at(-1), args[0]);
    return use.apply(this, args);
  };

  /** Every address with its method, such as "GET /orders/:id". */
  return function listRoutes(router: unknown, prefix = ""): { method: string; path: string }[] {
    return (router as AnyRouter).stack.flatMap(({ route, handle }) => {
      if (route) {
        const path = prefix + (route.path === "/" ? "" : route.path);
        const methods = new Set(route.stack.flatMap(({ method }) => (method ? [method] : [])));
        return [...methods].map((method) => ({ method: method.toUpperCase(), path }));
      }
      const isRouter = typeof handle === "function" && "stack" in handle;
      return isRouter ? listRoutes(handle, prefix + (mounts.get(handle) ?? "")) : [];
    });
  };
}
