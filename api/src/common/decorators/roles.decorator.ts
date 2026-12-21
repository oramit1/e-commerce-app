import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '../../modules/users/entities/user-role.enum.js';

export const ROLES_KEY = 'roles';

/** Restricts a route to the given roles. Without it, any logged-in user may call the route. */
export const Roles = (...roles: UserRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
