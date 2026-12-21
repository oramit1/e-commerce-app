/** Stable, client-facing error codes (architecture §5). Order/retry codes arrive in F3. */
export enum ErrorCode {
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  INVALID_CURSOR = 'INVALID_CURSOR',
  UNAUTHORIZED = 'UNAUTHORIZED',
  FORBIDDEN = 'FORBIDDEN',
  NOT_FOUND = 'NOT_FOUND',
  STOCK_BELOW_ZERO = 'STOCK_BELOW_ZERO',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}
