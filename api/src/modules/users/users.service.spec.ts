import type { DataSource } from 'typeorm';
import { UserRole } from './entities/user-role.enum.js';
import { UsersService } from './users.service.js';

describe('UsersService', () => {
  const row = { id: 'user-1', email: 'or@x.com', role: UserRole.CUSTOMER };

  function serviceReturning(rows: unknown[]) {
    const query = vi.fn().mockResolvedValue(rows);
    const service = new UsersService({ query } as unknown as DataSource);
    return { service, query };
  }

  it('finds or creates the user in one parameterized upsert, with the email normalized', async () => {
    const { service, query } = serviceReturning([row]);

    await expect(service.findOrCreateByEmail('  Or@X.com ')).resolves.toEqual(
      row,
    );
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(
      /INSERT INTO users[\s\S]*ON CONFLICT \(email\) DO UPDATE[\s\S]*RETURNING/,
    );
    expect(params).toEqual(['or@x.com']);
  });

  it('fails loudly if the upsert returns no row', async () => {
    const { service } = serviceReturning([]);
    await expect(service.findOrCreateByEmail('or@x.com')).rejects.toThrow(
      'returned no row',
    );
  });
});
