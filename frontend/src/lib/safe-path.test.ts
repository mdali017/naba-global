import { expect, it } from "vitest";
import { safePath } from "./safe-path";

it("keeps paths inside the app", () => {
  expect(safePath("/orders?page=2")).toBe("/orders?page=2");
});

it.each([undefined, "", "https://evil.test", "//evil.test", "/\\evil.test", ["/a", "/b"]])(
  "sends %s to the dashboard",
  (value) => expect(safePath(value)).toBe("/"),
);
