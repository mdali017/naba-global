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
  | "IN_USE"
  | "NUMBER_TOO_LOW"
  | "FILE_NOT_ALLOWED"
  | "CODE_TAKEN"
  | "SKU_TAKEN"
  | "ITEM_HAS_STOCK"
  | "USER_LINKED"
  | "READ_ONLY"
  | "USER_LIMIT"
  | "FILE_NOT_READABLE"
  | "TOO_MANY_ROWS"
  | "PERIOD_CLOSED"
  | "ALREADY_POSTED"
  | "ALREADY_REVERSED"
  | "INSUFFICIENT_STOCK"
  | "BACKDATED"
  | "WRONG_STATUS"
  | "EXCEEDS_ORDER"
  | "EXCEEDS_RECEIVED"
  | "EXCEEDS_DUE"
  | "DEPENDS_ON_LATER"
  | "HAS_BILL"
  | "HAS_PAYMENTS"
  | "INVOICE_TAKEN"
  | "OPENING_EXISTS"
  | "COST_BELOW_ZERO"
  | "SWITCHED_OFF"
  | "PRICE_MISSING"
  | "TAX_MISSING"
  | "DISCOUNT_TOO_LARGE"
  | "DISCOUNT_NEEDS_APPROVAL"
  | "CREDIT_BLOCKED"
  | "EXCEEDS_INVOICED"
  | "EXCEEDS_ADVANCE"
  | "HAS_REFUND"
  | "HAS_ALLOCATIONS"
  | "PRINT_UNAVAILABLE"
  | "BIN_MISSING"
  | "SALARY_EXISTS"
  | "NOT_BALANCED"
  | "BOOKS_DISAGREE"
  | "REPORT_TOO_LARGE"
  | "BACKUP_NOT_SET_UP"
  | "RESTORE_OPEN"
  | "USERS_ELSEWHERE"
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
