/** Stable codes the frontend translates. Never send user-facing text from here. */
export type ErrorCode =
  | "VALIDATION_FAILED"
  | "INVALID_REQUEST"
  | "PAYLOAD_TOO_LARGE"
  | "INVALID_CREDENTIALS"
  | "ACCOUNT_DISABLED"
  | "TOO_MANY_ATTEMPTS"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "EMAIL_TAKEN"
  | "NAME_TAKEN"
  | "ROLE_IN_USE"
  | "BUILT_IN_ROLE"
  | "OWN_ACCOUNT"
  | "LAST_ADMIN"
  | "LINK_INVALID"
  | "WRONG_PASSWORD"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}
