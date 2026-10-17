import fs from 'fs';
import { requireEnv } from './config.js';

requireEnv('DATABASE_URL');
const { db } = await import('./db.js');

const sql = fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
await db.query(sql);
console.log('Schema applied.');
await db.end();
