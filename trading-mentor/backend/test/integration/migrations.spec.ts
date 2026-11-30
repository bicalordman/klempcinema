import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Pool } from 'pg';
import { migrateDown, migrateUp, migrationStatus } from '../../src/db/migrate';

const MIGRATIONS = join(__dirname, '..', '..', 'migrations');
const EXPECTED_TABLES = [
  'agent_runs', 'chat_messages', 'chat_sessions', 'discipline_daily', 'discipline_events', 'import_batches', 'journal_entries',
  'market_events', 'morning_briefings', 'pattern_insights', 'psychology_profiles', 'psychology_snapshots', 'rag_documents',
  'reports', 'trades', 'user_settings', 'users',
];

describe('PostgreSQL migrations (run against a real scratch database)', () => {
  const dbName = `tm_mig_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  let admin: Pool;
  let pool: Pool;

  beforeAll(async () => {
    const base = new URL(process.env.TEST_DATABASE_URL as string);
    admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    await admin.query(`CREATE DATABASE ${dbName}`);
    base.pathname = `/${dbName}`;
    pool = new Pool({ connectionString: base.toString() });
  });

  afterAll(async () => {
    await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await admin.end();
  });

  const tables = async () =>
    (await pool.query<{ tablename: string }>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`)).rows.map((r) => r.tablename);

  it('applies every migration to an empty database', async () => {
    expect(await migrateUp(pool, MIGRATIONS)).toEqual(['0001_core', '0002_engines', '0003_chat_rag_agents']);
    expect(await tables()).toEqual([...EXPECTED_TABLES, 'schema_migrations'].sort());
    const status = await migrationStatus(pool, MIGRATIONS);
    expect(status.every((s) => s.applied)).toBe(true);
  });

  it('is idempotent', async () => {
    expect(await migrateUp(pool, MIGRATIONS)).toEqual([]);
  });

  it('enforces the schema constraints that the application relies on', async () => {
    const user = await pool.query<{ id: string }>(`INSERT INTO users (email, password_hash, display_name) VALUES ('A@Example.com', 'h', 'A') RETURNING id`);
    const id = user.rows[0].id;
    await expect(pool.query(`INSERT INTO users (email, password_hash, display_name) VALUES ('a@example.com', 'h', 'B')`)).rejects.toThrow(/users_email_lower_uq/);
    await expect(pool.query(`INSERT INTO user_settings (user_id, max_trades_per_day) VALUES ($1, 4)`, [id])).rejects.toThrow(/max_trades_per_day/);
    await pool.query(`INSERT INTO user_settings (user_id) VALUES ($1)`, [id]);
    const base = `INSERT INTO trades (user_id, instrument, direction, opened_at, entry_price, size, trade_date`;
    await expect(pool.query(`${base}) VALUES ($1,'X','BUY','2026-01-05T09:00Z',1,1,'2026-01-05')`, [id])).rejects.toThrow(/direction/);
    await expect(pool.query(`${base}, closed_at) VALUES ($1,'X','LONG','2026-01-05T09:00Z',1,1,'2026-01-05','2026-01-05T09:10Z')`, [id])).rejects.toThrow(/trades_closed_consistent/);
    await expect(pool.query(`${base}, closed_at, exit_price, pnl) VALUES ($1,'X','LONG','2026-01-05T09:00Z',1,1,'2026-01-05','2026-01-05T08:00Z',1,1)`, [id])).rejects.toThrow(/trades_closed_consistent/);
    await pool.query(`${base}, external_id, source) VALUES ($1,'X','LONG','2026-01-05T09:00Z',1,1,'2026-01-05','e1','csv')`, [id]);
    await expect(pool.query(`${base}, external_id, source) VALUES ($1,'X','LONG','2026-01-05T09:00Z',1,1,'2026-01-05','e1','csv')`, [id])).rejects.toThrow(/trades_external_uq/);
    await pool.query('DELETE FROM users WHERE id = $1', [id]);
    expect((await pool.query('SELECT count(*)::int AS n FROM trades')).rows[0].n).toBe(0);
  });

  it('rolls back every migration and can re-apply them', async () => {
    expect(await migrateDown(pool, MIGRATIONS, 10)).toEqual(['0003_chat_rag_agents', '0002_engines', '0001_core']);
    expect(await tables()).toEqual(['schema_migrations']);
    expect(await migrateUp(pool, MIGRATIONS)).toHaveLength(3);
    expect(await tables()).toContain('trades');
  });

  it('detects a modified, already applied migration', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    cpSync(MIGRATIONS, dir, { recursive: true });
    writeFileSync(join(dir, '0001_core.up.sql'), readFileSync(join(dir, '0001_core.up.sql'), 'utf8') + '\n-- tampered\n');
    await expect(migrateUp(pool, dir)).rejects.toThrow(/Checksum mismatch/);
  });

  it('rolls a failing migration back atomically', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    cpSync(MIGRATIONS, dir, { recursive: true });
    writeFileSync(join(dir, '0004_broken.up.sql'), 'CREATE TABLE half_done (id int); SELECT * FROM does_not_exist;');
    writeFileSync(join(dir, '0004_broken.down.sql'), 'DROP TABLE IF EXISTS half_done;');
    await expect(migrateUp(pool, dir)).rejects.toThrow(/0004_broken failed/);
    expect(await tables()).not.toContain('half_done');
    const status = await migrationStatus(pool, dir);
    expect(status.find((s) => s.version === '0004')!.applied).toBe(false);
  });
});
