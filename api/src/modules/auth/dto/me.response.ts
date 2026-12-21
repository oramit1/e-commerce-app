import type { AuthUser } from '../../../common/auth/auth-user.js';
import type { UserRole } from '../../users/entities/user-role.enum.js';

export class MeResponse {
  readonly id: string;
  readonly email: string;
  readonly role: UserRole;

  constructor(user: AuthUser) {
    this.id = user.id;
    this.email = user.email;
    this.role = user.role;
  }
}
