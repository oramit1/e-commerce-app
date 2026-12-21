import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hand-written to match architecture.md §4 exactly (trigram + partial DESC indexes
 * cannot be expressed through entity decorators).
 */
export class InitialSchema1766300000000 implements MigrationInterface {
  name = 'InitialSchema1766300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

    await queryRunner.query(
      `CREATE TYPE user_role AS ENUM ('ADMIN', 'CUSTOMER')`,
    );
    await queryRunner.query(`CREATE TYPE order_status AS ENUM ('CREATED')`);

    await queryRunner.query(`
      CREATE TABLE users (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email       TEXT NOT NULL UNIQUE,
        role        user_role NOT NULL DEFAULT 'CUSTOMER',
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    await queryRunner.query(`
      CREATE TABLE products (
        id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name         TEXT NOT NULL,
        description  TEXT,
        price_cents  INTEGER NOT NULL CHECK (price_cents >= 0),
        stock        INTEGER NOT NULL CHECK (stock >= 0),
        is_active    BOOLEAN NOT NULL DEFAULT true,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    await queryRunner.query(`
      CREATE TABLE orders (
        id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id      UUID NOT NULL REFERENCES users(id),
        status       order_status NOT NULL DEFAULT 'CREATED',
        total_cents  INTEGER NOT NULL CHECK (total_cents >= 0),
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    await queryRunner.query(`
      CREATE TABLE order_items (
        id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id          UUID NOT NULL REFERENCES orders(id),
        product_id        UUID NOT NULL REFERENCES products(id),
        quantity          INTEGER NOT NULL CHECK (quantity > 0),
        unit_price_cents  INTEGER NOT NULL CHECK (unit_price_cents >= 0),
        UNIQUE (order_id, product_id)
      )`);

    await queryRunner.query(
      `CREATE INDEX idx_products_name_trgm ON products USING GIN (name gin_trgm_ops)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_products_active_created ON products (created_at DESC, id DESC) WHERE is_active = true`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_orders_user_created ON orders (user_id, created_at DESC, id DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_orders_created ON orders (created_at DESC, id DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX idx_order_items_order ON order_items (order_id)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE order_items`);
    await queryRunner.query(`DROP TABLE orders`);
    await queryRunner.query(`DROP TABLE products`);
    await queryRunner.query(`DROP TABLE users`);
    await queryRunner.query(`DROP TYPE order_status`);
    await queryRunner.query(`DROP TYPE user_role`);
    // pg_trgm is left installed: other objects in the database may depend on it.
  }
}
