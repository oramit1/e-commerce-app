import type { Request } from 'express';
import { UserRole } from '../../modules/users/entities/user-role.enum.js';

/** The caller's identity, always taken from the verified token, never from the request body or query. */
export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
}

const USER_ROLES: ReadonlySet<string> = new Set(Object.values(UserRole));

/** A valid signature only proves who issued the token; this proves it has the shape we rely on. */
export function isJwtPayload(value: unknown): value is JwtPayload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { sub, email, role } = value as Record<string, unknown>;
  return (
    typeof sub === 'string' &&
    sub.length > 0 &&
    typeof email === 'string' &&
    typeof role === 'string' &&
    USER_ROLES.has(role)
  );
}
