import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '../../modules/users/entities/user-role.enum.js';
import type { AuthenticatedRequest } from '../auth/auth-user.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { ForbiddenError, UnauthorizedError } from '../errors/app-error.js';

/** Runs after JwtAuthGuard, so request.user is already set for every non-public route. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<
      UserRole[] | undefined
    >(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (!requiredRoles?.length) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) {
      throw new UnauthorizedError();
    }
    if (!requiredRoles.includes(user.role)) {
      throw new ForbiddenError();
    }
    return true;
  }
}
