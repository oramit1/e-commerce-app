import { DataSource } from 'typeorm';
import { loadAppConfig } from '../src/config/configuration.js';
import { buildDataSourceOptions } from '../src/database/data-source-options.js';

/** Brings the isolated test database up to the latest schema before any e2e suite runs. */
export default async function setup(): Promise<void> {
  const dataSource = new DataSource(buildDataSourceOptions(loadAppConfig().db));
  await dataSource.initialize();
  try {
    await dataSource.runMigrations({ transaction: 'all' });
  } finally {
    await dataSource.destroy();
  }
}
