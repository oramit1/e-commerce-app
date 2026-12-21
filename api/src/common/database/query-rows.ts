import type { DataSource, QueryRunner } from 'typeorm';

/**
 * TypeORM's dataSource.query() returns [rows, rowCount] for UPDATE/DELETE but plain rows for
 * SELECT/INSERT. The structured result exposes `records` consistently for every statement.
 * Use this inside a transaction (pass the transaction's query runner).
 */
export async function queryRows<T>(
  runner: QueryRunner,
  sql: string,
  params: unknown[],
): Promise<T[]> {
  const result = await runner.query(sql, params, true);
  return result.records as T[];
}

/** Same as queryRows, outside a transaction: borrows a pooled connection and always releases it. */
export async function queryRowsOnce<T>(
  dataSource: DataSource,
  sql: string,
  params: unknown[],
): Promise<T[]> {
  const runner = dataSource.createQueryRunner();
  try {
    return await queryRows<T>(runner, sql, params);
  } finally {
    await runner.release();
  }
}
