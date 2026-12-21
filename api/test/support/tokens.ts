import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { UserRole } from '../../src/modules/users/entities/user-role.enum.js';
import { uniqueEmail } from './emails.js';

/** Creates a fresh user with the given role (admins only exist via direct insert) and logs in. */
export async function tokenFor(
  app: INestApplication<App>,
  role: UserRole,
): Promise<string> {
  const email = uniqueEmail(role.toLowerCase());
  if (role === UserRole.ADMIN) {
    await app
      .get(DataSource)
      .query('INSERT INTO users (email, role) VALUES ($1, $2)', [
        email,
        UserRole.ADMIN,
      ]);
  }
  const res = await request(app.getHttpServer())
    .post('/auth/login')
    .send({ email })
    .expect(200);
  return (res.body as { token: string }).token;
}
