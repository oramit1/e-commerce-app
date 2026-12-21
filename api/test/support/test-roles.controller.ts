import { Controller, Get } from '@nestjs/common';
import { Roles } from '../../src/common/decorators/roles.decorator.js';
import { UserRole } from '../../src/modules/users/entities/user-role.enum.js';

export const ADMIN_ONLY_TEST_PATH = '/test-only/admin';

/** Test-only route to prove RolesGuard end to end before F2 adds real admin routes. Never in src/. */
@Controller('test-only')
export class TestRolesController {
  @Roles(UserRole.ADMIN)
  @Get('admin')
  adminOnly(): { ok: true } {
    return { ok: true };
  }
}
