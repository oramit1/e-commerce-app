import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Order proposals for the chat assistant: exactly architecture.md §7.2. */
export class OrderProposals1766400000000 implements MigrationInterface {
  name = 'OrderProposals1766400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE proposal_status AS ENUM ('OPEN', 'CONFIRMED', 'CANCELLED')`,
    );

    await queryRunner.query(`
      CREATE TABLE order_proposals (
        id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id      UUID NOT NULL REFERENCES users(id),
        status       proposal_status NOT NULL DEFAULT 'OPEN',
        total_cents  INTEGER NOT NULL CHECK (total_cents >= 0),
        expires_at   TIMESTAMPTZ NOT NULL,
        order_id     UUID REFERENCES orders(id),
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        confirmed_at TIMESTAMPTZ,
        CHECK ((status = 'CONFIRMED') = (order_id IS NOT NULL))
      )`);

    await queryRunner.query(`
      CREATE TABLE order_proposal_items (
        proposal_id      UUID NOT NULL REFERENCES order_proposals(id),
        product_id       UUID NOT NULL REFERENCES products(id),
        quantity         INTEGER NOT NULL CHECK (quantity > 0),
        unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
        PRIMARY KEY (proposal_id, product_id)
      )`);

    await queryRunner.query(
      `CREATE INDEX idx_order_proposals_user ON order_proposals (user_id, created_at DESC)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Dropping the tables drops their index and constraints too.
    await queryRunner.query(`DROP TABLE order_proposal_items`);
    await queryRunner.query(`DROP TABLE order_proposals`);
    await queryRunner.query(`DROP TYPE proposal_status`);
  }
}
