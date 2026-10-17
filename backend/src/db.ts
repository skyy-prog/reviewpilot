import pg from 'pg';
import { config } from './config.js';

const isLocal = /localhost|127\.0\.0\.1/.test(config.databaseUrl || '');

export const db = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: isLocal ? false : { rejectUnauthorized: false },
});
