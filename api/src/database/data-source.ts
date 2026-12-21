import { DataSource } from 'typeorm';
import { loadAppConfig } from '../config/configuration.js';
import { buildDataSourceOptions } from './data-source-options.js';

/** Entry point for the TypeORM CLI and the seed script. The Nest app uses DatabaseModule instead. */
const dataSource = new DataSource(buildDataSourceOptions(loadAppConfig().db));
export default dataSource;
