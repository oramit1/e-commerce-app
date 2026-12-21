import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { UserRole } from '../src/modules/users/entities/user-role.enum.js';
import { createTestApp } from './support/create-test-app.js';
import { uniqueEmail } from './support/emails.js';
import {
  ADMIN_ONLY_TEST_PATH,
  TestRolesController,
} from './support/test-roles.controller.js';

const CONCURRENT_LOGINS = 5;

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;

  beforeAll(async () => {
    app = await createTestApp([TestRolesController]);
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  async function login(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email })
      .expect(200);
    const body = res.body as { token: unknown };
    expect(typeof body.token).toBe('string');
    return body.token as string;
  }

  function me(token: string) {
    return request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${token}`);
  }

  async function countUsers(email: string): Promise<number> {
    const rows: { count: number }[] = await dataSource.query(
      'SELECT count(*)::int AS count FROM users WHERE email = $1',
      [email],
    );
    return rows[0]?.count ?? 0;
  }

  describe('POST /auth/login', () => {
    it('creates a CUSTOMER for a new email and returns a token that /auth/me accepts', async () => {
      const email = uniqueEmail('new');
      const token = await login(email);

      const res = await me(token).expect(200);
      expect(res.body).toEqual({
        id: expect.any(String),
        email,
        role: UserRole.CUSTOMER,
      });
    });

    it('logs in an existing admin with role ADMIN', async () => {
      const email = uniqueEmail('admin');
      await dataSource.query(
        'INSERT INTO users (email, role) VALUES ($1, $2)',
        [email, UserRole.ADMIN],
      );

      const res = await me(await login(email)).expect(200);
      expect(res.body).toMatchObject({ email, role: UserRole.ADMIN });
    });

    it('A6: treats different casing and surrounding spaces as the same user', async () => {
      const email = uniqueEmail('mixed');
      const first = await me(await login(` ${email.toUpperCase()} `)).expect(
        200,
      );
      const second = await me(await login(email)).expect(200);

      expect(first.body).toEqual(second.body);
      expect(await countUsers(email)).toBe(1);
    });

    it('C9: concurrent first logins with the same new email all succeed and create one user', async () => {
      const email = uniqueEmail('race');
      const responses = await Promise.all(
        Array.from({ length: CONCURRENT_LOGINS }, () =>
          request(app.getHttpServer()).post('/auth/login').send({ email }),
        ),
      );

      expect(responses.map((r) => r.status)).toEqual(
        Array(CONCURRENT_LOGINS).fill(200),
      );
      const ids = await Promise.all(
        responses.map(async (r) => {
          const res = await me((r.body as { token: string }).token).expect(200);
          return (res.body as { id: string }).id;
        }),
      );
      expect(new Set(ids).size).toBe(1);
      expect(await countUsers(email)).toBe(1);
    });

    it('rejects an invalid email with 400 VALIDATION_ERROR and field details', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'not-an-email' })
        .expect(400);

      expect(res.body).toEqual({
        code: 'VALIDATION_ERROR',
        message: expect.any(String),
        details: [
          {
            field: 'email',
            messages: expect.arrayContaining(['email must be an email']),
          },
        ],
      });
    });

    it('rejects extra body fields with 400 VALIDATION_ERROR (whitelist)', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: uniqueEmail(), role: UserRole.ADMIN })
        .expect(400);

      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [
          { field: 'role', messages: ['property role should not exist'] },
        ],
      });
    });
  });

  describe('A4: GET /auth/me without a valid token', () => {
    async function expectUnauthorized(authorization?: string): Promise<void> {
      const req = request(app.getHttpServer()).get('/auth/me');
      if (authorization) {
        req.set('Authorization', authorization);
      }
      const res = await req.expect(401);
      expect(res.body).toEqual({
        code: 'UNAUTHORIZED',
        message: expect.any(String),
      });
    }

    it('returns 401 without a token', async () => {
      await expectUnauthorized();
    });

    it('returns 401 with a garbage token', async () => {
      await expectUnauthorized('Bearer not.a.jwt');
    });

    it('returns 401 with an expired token', async () => {
      const expired = await app
        .get(JwtService)
        .signAsync(
          { sub: 'user-1', email: 'expired@e2e.test', role: UserRole.CUSTOMER },
          { expiresIn: -60 },
        );
      await expectUnauthorized(`Bearer ${expired}`);
    });

    it('returns 401 with a token signed by another secret', async () => {
      const forged = await new JwtService().signAsync(
        { sub: 'user-1', email: 'forged@e2e.test', role: UserRole.ADMIN },
        { secret: 'not-the-real-secret-at-all' },
      );
      await expectUnauthorized(`Bearer ${forged}`);
    });
  });

  describe('roles', () => {
    it('returns 403 FORBIDDEN when a customer calls an admin-only route', async () => {
      const token = await login(uniqueEmail('customer'));
      const res = await request(app.getHttpServer())
        .get(ADMIN_ONLY_TEST_PATH)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
      expect(res.body).toEqual({
        code: 'FORBIDDEN',
        message: expect.any(String),
      });
    });

    it('lets an admin through an admin-only route', async () => {
      const email = uniqueEmail('admin');
      await dataSource.query(
        'INSERT INTO users (email, role) VALUES ($1, $2)',
        [email, UserRole.ADMIN],
      );
      await request(app.getHttpServer())
        .get(ADMIN_ONLY_TEST_PATH)
        .set('Authorization', `Bearer ${await login(email)}`)
        .expect(200, { ok: true });
    });

    it('returns 401 (not 403) on an admin-only route without a token', async () => {
      await request(app.getHttpServer()).get(ADMIN_ONLY_TEST_PATH).expect(401);
    });
  });
});
