import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { User } from './entities/user.entity.js';
import { normalizeEmail } from './email.js';

export type UserIdentity = Pick<User, 'id' | 'email' | 'role'>;

/**
 * One atomic statement: concurrent first logins with the same email all get the same row,
 * never a duplicate and never a unique-violation error (edge case C9). The no-op DO UPDATE
 * makes RETURNING yield the existing row; DO NOTHING would return nothing on conflict.
 * New users always get the column default role (CUSTOMER); admins come only from the seed.
 */
const FIND_OR_CREATE_SQL = `
  INSERT INTO users (email) VALUES ($1)
  ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
  RETURNING id, email, role`;

@Injectable()
export class UsersService {
  constructor(private readonly dataSource: DataSource) {}

  async findOrCreateByEmail(email: string): Promise<UserIdentity> {
    const rows: UserIdentity[] = await this.dataSource.query(
      FIND_OR_CREATE_SQL,
      [normalizeEmail(email)],
    );
    const [user] = rows;
    if (!user) {
      throw new Error('find-or-create returned no row');
    }
    return user;
  }
}
