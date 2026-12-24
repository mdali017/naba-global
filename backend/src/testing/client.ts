import request from "supertest";
import { createApp } from "../app.js";
import { testPassword } from "./fixtures.js";

const app = createApp();
type Method = "get" | "post" | "patch" | "delete";

/** Calls the API like the web app does. */
export const call = (method: Method, path: string, body?: object, cookie = "") =>
  request(app)[method](`/api/v1${path}`)
    .set({ Origin: "http://localhost:3000", Cookie: cookie })
    .send(body);

/** Signs in and returns a client that keeps the session. */
export async function signInAs(email: string, password = testPassword) {
  const res = await call("post", "/auth/login", { email, password });
  if (res.status !== 204) throw new Error(`Sign-in failed with status ${res.status}`);
  const cookie = res.get("Set-Cookie")![0]!.split(";")[0]!;

  return {
    get: (path: string) => call("get", path, undefined, cookie),
    post: (path: string, body: object = {}) => call("post", path, body, cookie),
    patch: (path: string, body: object) => call("patch", path, body, cookie),
    delete: (path: string) => call("delete", path, undefined, cookie),
    download: (path: string) =>
      call("get", path, undefined, cookie)
        .buffer(true)
        .parse((res, done) => {
          const parts: Buffer[] = [];
          res.on("data", (part: Buffer) => parts.push(part));
          res.on("end", () => done(null, Buffer.concat(parts)));
        }),
    upload: (method: "put" | "post", path: string, content: Buffer, type = "image/png") =>
      request(app)[method](`/api/v1${path}`)
        .set({ Origin: "http://localhost:3000", Cookie: cookie, "Content-Type": type })
        .send(content),
  };
}
