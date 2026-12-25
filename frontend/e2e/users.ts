import { port } from "../playwright.config";

/** Made-up users that the backend's `test:server` creates in its temporary database. */
export const roles = ["admin", "accounts", "sales", "factory", "platform"] as const;
export type Role = (typeof roles)[number];

export const emailOf = (role: Role) => `${role}@example.test`;
export const password = "test-password-1";
export const sessionFile = (role: Role) => `test-results/${port}/.sessions/${role}.json`;
