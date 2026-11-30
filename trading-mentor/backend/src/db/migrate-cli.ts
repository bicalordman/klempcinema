import { join } from 'path';
import { Pool } from 'pg';
import { migrateDown, migrateUp, migrationStatus } from './migrate';

const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ?? join(__dirname, '..', '..', 'migrations');

async function main(): Promise<void> {
  const [command = 'up', arg] = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString: url });
  try {
    if (command === 'up') {
      const ran = await migrateUp(pool, MIGRATIONS_DIR);
      console.log(ran.length ? `Applied: ${ran.join(', ')}` : 'Nothing to apply');
    } else if (command === 'down') {
      const reverted = await migrateDown(pool, MIGRATIONS_DIR, arg ? Number(arg) : 1);
      console.log(reverted.length ? `Reverted: ${reverted.join(', ')}` : 'Nothing to revert');
    } else if (command === 'status') {
      for (const s of await migrationStatus(pool, MIGRATIONS_DIR)) {
        console.log(`${s.applied ? 'applied ' : 'pending '} ${s.version}_${s.name}`);
      }
    } else {
      throw new Error(`Unknown command ${command}. Use up | down [steps] | status`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
