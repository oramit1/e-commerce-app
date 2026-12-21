import type { JwtSignOptions } from '@nestjs/jwt';

type JwtExpiresIn = NonNullable<JwtSignOptions['expiresIn']>;
type JwtDurationString = Extract<JwtExpiresIn, string>;

/** Formats accepted by the `ms` library that jsonwebtoken uses, e.g. `1h`, `30m`, `7 days`. */
const DURATION_PATTERN =
  /^\d+(\.\d+)?\s*(ms|msecs?|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|y|yrs?|years?)?$/i;

function isJwtDuration(value: string): value is JwtDurationString {
  return DURATION_PATTERN.test(value);
}

/** Fails at startup instead of on the first login when JWT_EXPIRES_IN is malformed. */
export function toJwtExpiresIn(value: string): JwtDurationString {
  if (!isJwtDuration(value)) {
    throw new Error(
      `JWT_EXPIRES_IN "${value}" is not a valid duration (e.g. 1h, 30m, 7d)`,
    );
  }
  return value;
}
