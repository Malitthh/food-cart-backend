const STATUS = Object.freeze({
  VALIDATION: 400,
  NOT_SIGNED_IN: 401,
  WRONG_LOGIN: 401,
  FORBIDDEN: 403,
  NOT_APPROVED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  OUT_OF_STOCK: 409,
  SLOT_FULL: 409,
  NO_DELIVERY: 409,
  WAY_CHANGED: 409,
  PRICE_CHANGED: 409,
  ORDER_EXISTS: 409,
  PAYOUT_CHANGED: 409,
  TOO_MANY_REQUESTS: 429,
  INTERNAL: 500,
});

/** An answer we planned for. Its message is safe to show to a person. Anything else becomes INTERNAL. */
export class AppError extends Error {
  /**
   * @param {keyof typeof STATUS} code
   * @param {string} message
   * @param {{ fields?: Record<string, string>, items?: object[], order?: { id: string, number: string } }} [details]
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

export const notFound = (what) => new AppError('NOT_FOUND', `${what} was not found.`);
export const conflict = (message) => new AppError('CONFLICT', message);
export const invalidField = (field, message) =>
  new AppError('VALIDATION', 'Please check the form.', { fields: { [field]: message } });
