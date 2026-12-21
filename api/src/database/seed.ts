import dataSource from './data-source.js';
import { SEED_PRODUCTS, SEED_USERS } from './seed-data.js';

/**
 * Idempotent: existing rows are left untouched, so a re-run never resets stock or duplicates data.
 * products.name has no unique constraint, hence INSERT ... WHERE NOT EXISTS instead of ON CONFLICT.
 */
async function seed(): Promise<void> {
  await dataSource.initialize();
  try {
    await dataSource.transaction(async (manager) => {
      let usersInserted = 0;
      for (const user of SEED_USERS) {
        const rows: unknown[] = await manager.query(
          `INSERT INTO users (email, role) VALUES ($1, $2)
           ON CONFLICT (email) DO NOTHING
           RETURNING id`,
          [user.email, user.role],
        );
        usersInserted += rows.length;
      }

      let productsInserted = 0;
      for (const product of SEED_PRODUCTS) {
        const rows: unknown[] = await manager.query(
          `INSERT INTO products (name, description, price_cents, stock, is_active)
           SELECT $1, $2, $3, $4, $5
           WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = $1)
           RETURNING id`,
          [
            product.name,
            product.description,
            product.priceCents,
            product.stock,
            product.isActive,
          ],
        );
        productsInserted += rows.length;
      }

      console.log(
        `Seed complete: ${usersInserted}/${SEED_USERS.length} users and ` +
          `${productsInserted}/${SEED_PRODUCTS.length} products inserted (others already existed).`,
      );
    });
  } finally {
    await dataSource.destroy();
  }
}

await seed();
