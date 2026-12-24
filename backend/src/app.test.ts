import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

const app = createApp();
const origin = "http://localhost:3000";

describe("API foundation", () => {
  it("reports that the API and database work", async () => {
    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ status: "ok", database: "ok" });
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("returns the standard error shape for an unknown route", async () => {
    const res = await request(app).get("/api/v1/nope");

    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({
      code: "NOT_FOUND",
      requestId: res.headers["x-request-id"],
    });
  });

  it("rejects malformed JSON without leaking internals", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set({ Origin: origin, "Content-Type": "application/json" })
      .send("{bad json");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_REQUEST");
    expect(JSON.stringify(res.body)).not.toContain("SyntaxError");
  });

  it("rejects a body over the size limit", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("Origin", origin)
      .send({ text: "x".repeat(1_100_000) });

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it.each([undefined, "http://evil.test"])("refuses a change sent from origin %s", async (from) => {
    const post = request(app).post("/api/v1/auth/login");
    if (from) post.set("Origin", from);
    const res = await post.send({ email: "a@example.test", password: "x" });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });
});
