import { join } from 'path';
import { Pool } from 'pg';
import { migrateUp } from '../../src/db/migrate';

export default async function globalSetup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is required to run the integration/API/agent/RAG tests');
  const pool = new Pool({ connectionString: url });
  try {
    await migrateUp(pool, join(__dirname, '..', '..', 'migrations'));
  } finally {
    await pool.end();
  }
}
