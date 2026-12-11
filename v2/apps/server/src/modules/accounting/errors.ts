// Error answers of the accounting API: `{ error: { code, message } }`, never an empty 200.

export const ERROR_STATUS = {
  invalid_request: 400,
  access_denied: 401,
  not_found: 404,
  not_final: 409,
  unsupported_offer_type: 422,
  /** a stored offer without its stored price — this API never computes one */
  pricing_not_stored: 422,
  not_configured: 503,
} as const;
export type AccountingErrorCode = keyof typeof ERROR_STATUS;

export class AccountingError extends Error {
  constructor(readonly code: AccountingErrorCode, message: string) { super(message); }
}
