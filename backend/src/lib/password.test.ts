import { expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password.js";

it("accepts only the right password", async () => {
  const hash = await hashPassword("গোপন-password");

  expect(await verifyPassword("গোপন-password", hash)).toBe(true);
  expect(await verifyPassword("গোপন-passwore", hash)).toBe(false);
});

it("gives the same password a different hash each time", async () => {
  expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
});

it("never accepts a password for an account that does not exist", async () => {
  expect(await verifyPassword("no account uses this password", undefined)).toBe(false);
});

it("reads hashes made by other Argon2 tools", async () => {
  // Reference vector from the phc-winner-argon2 test suite.
  const hash =
    "$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc";
  expect(await verifyPassword("password", hash)).toBe(true);
});
