import { afterEach, expect, it, vi } from "vitest";
import { api } from "./api-client";

afterEach(() => vi.unstubAllGlobals());
const answer = (status: number, body: string | null) =>
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(body, { status })));

it("takes an answer without a body as done, whatever its status", async () => {
  for (const status of [200, 202, 204]) {
    answer(status, null);
    await expect(api("/something", { method: "POST" })).resolves.toBeUndefined();
  }
});

it("returns the data, and the code of an error", async () => {
  answer(200, '{"data":{"id":"1"}}');
  await expect(api("/something")).resolves.toEqual({ id: "1" });
  answer(409, '{"error":{"code":"WRONG_STATUS","details":{"status":"POSTED"}}}');
  await expect(api("/something")).rejects.toMatchObject({
    code: "WRONG_STATUS",
    status: 409,
    details: { status: "POSTED" },
  });
  answer(502, "<html>Bad gateway</html>");
  await expect(api("/something")).rejects.toMatchObject({ code: "INTERNAL_ERROR", status: 502 });
});
