import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '../../modules/users/entities/user-role.enum.js';
import type { AuthUser } from '../auth/auth-user.js';
import { Roles } from '../decorators/roles.decorator.js';
import { ForbiddenError, UnauthorizedError } from '../errors/app-error.js';
import { RolesGuard } from './roles.guard.js';

class SampleController {
  open(this: void): void {}

  @Roles(UserRole.ADMIN)
  adminOnly(this: void): void {}
}

function contextFor(handler: () => void, user?: AuthUser): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => SampleController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

const customer: AuthUser = {
  id: 'u1',
  email: 'c@x.com',
  role: UserRole.CUSTOMER,
};
const admin: AuthUser = { id: 'u2', email: 'a@x.com', role: UserRole.ADMIN };

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());
  const { open, adminOnly } = SampleController.prototype;

  it('allows any logged-in user when the route has no @Roles', () => {
    expect(guard.canActivate(contextFor(open, customer))).toBe(true);
  });

  it('allows a user whose role matches', () => {
    expect(guard.canActivate(contextFor(adminOnly, admin))).toBe(true);
  });

  it('rejects a user with another role with ForbiddenError', () => {
    expect(() => guard.canActivate(contextFor(adminOnly, customer))).toThrow(
      ForbiddenError,
    );
  });

  it('rejects a role-restricted route when no user is attached', () => {
    expect(() => guard.canActivate(contextFor(adminOnly))).toThrow(
      UnauthorizedError,
    );
  });
});
