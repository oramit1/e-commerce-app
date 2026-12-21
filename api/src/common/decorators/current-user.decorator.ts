import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest, AuthUser } from '../auth/auth-user.js';
import { UnauthorizedError } from '../errors/app-error.js';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    // Only reachable on a @Public() route by mistake; fail closed rather than return undefined.
    if (!user) {
      throw new UnauthorizedError();
    }
    return user;
  },
);
