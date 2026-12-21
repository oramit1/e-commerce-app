import type { JwtService } from '@nestjs/jwt';
import type { UsersService } from '../users/users.service.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import { AuthService } from './auth.service.js';
import { toJwtExpiresIn } from './jwt-expires-in.js';

describe('AuthService', () => {
  it('signs a token with sub, email and role of the found-or-created user', async () => {
    const user = { id: 'user-1', email: 'or@x.com', role: UserRole.ADMIN };
    const findOrCreateByEmail = vi.fn().mockResolvedValue(user);
    const signAsync = vi.fn().mockResolvedValue('signed.jwt.token');
    const service = new AuthService(
      { findOrCreateByEmail } as unknown as UsersService,
      { signAsync } as unknown as JwtService,
    );

    await expect(service.login('or@x.com')).resolves.toEqual({
      token: 'signed.jwt.token',
    });
    expect(findOrCreateByEmail).toHaveBeenCalledWith('or@x.com');
    expect(signAsync).toHaveBeenCalledWith({
      sub: 'user-1',
      email: 'or@x.com',
      role: 'ADMIN',
    });
  });
});

describe('toJwtExpiresIn', () => {
  it.each(['1h', '30m', '7d', '3600', '2 days'])('accepts %s', (value) => {
    expect(toJwtExpiresIn(value)).toBe(value);
  });

  it.each(['', 'soon', '1 fortnight', '-1h'])('rejects %j', (value) => {
    expect(() => toJwtExpiresIn(value)).toThrow('not a valid duration');
  });
});
