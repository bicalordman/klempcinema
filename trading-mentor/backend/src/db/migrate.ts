import { createHash } from 'crypto';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Pool, PoolClient } from 'pg';

export interface MigrationFile {
  version: string;
  name: string;
  up: string;
  down: string;
  checksum: string;
}

export interface MigrationStatus {
  version: string;
  name: string;
  applied: boolean;
  appliedAt?: Date;
}

const LOCK_KEY = 727_001;
const FILE_RE = /^(\d{4})_([a-z0-9_]+)\.(up|down)\.sql$/;

export function loadMigrations(dir: string): MigrationFile[] {
  const parts = new Map<string, { name: string; up?: string; down?: string }>();
  for (const file of readdirSync(dir).sort()) {
    const m = FILE_RE.exec(file);
    if (!m) continue;
    const [, version, name, dir_] = m;
    const entry = parts.get(version) ?? { name };
    if (entry.name !== name) throw new Error(`Migration ${version} has inconsistent names`);
    entry[dir_ as 'up' | 'down'] = readFileSync(join(dir, file), 'utf8');
    parts.set(version, entry);
  }
  return [...parts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([version, e]) => {
      if (!e.up || !e.down) throw new Error(`Migration ${version}_${e.name} needs both .up.sql and .down.sql`);
      return {
        version,
        name: e.name,
        up: e.up,
        down: e.down,
        checksum: createHash('sha256').update(e.up).digest('hex'),
      };
    });
}

async function ensureTable(client: PoolClient): Promise<void> {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    text PRIMARY KEY,
    name       text NOT NULL,
    checksum   text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
}

async function withLock<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await ensureTable(client);
    return await fn(client);
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}

export async function migrateUp(pool: Pool, dir: string): Promise<string[]> {
  const migrations = loadMigrations(dir);
  return withLock(pool, async (client) => {
    const { rows } = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations',
    );
    const applied = new Map(rows.map((r) => [r.version, r.checksum]));
    const ran: string[] = [];
    for (const m of migrations) {
      const existing = applied.get(m.version);
      if (existing !== undefined) {
        if (existing !== m.checksum) throw new Error(`Checksum mismatch for applied migration ${m.version}_${m.name}`);
        continue;
      }
      try {
        await client.query('BEGIN');
        await client.query(m.up);
        await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [
          m.version,
          m.name,
          m.checksum,
        ]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${m.version}_${m.name} failed: ${(err as Error).message}`);
      }
      ran.push(`${m.version}_${m.name}`);
    }
    return ran;
  });
}

export async function migrateDown(pool: Pool, dir: string, steps = 1): Promise<string[]> {
  const migrations = new Map(loadMigrations(dir).map((m) => [m.version, m]));
  return withLock(pool, async (client) => {
    const { rows } = await client.query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT $1',
      [steps],
    );
    const reverted: string[] = [];
    for (const { version } of rows) {
      const m = migrations.get(version);
      if (!m) throw new Error(`Applied migration ${version} has no file on disk`);
      try {
        await client.query('BEGIN');
        await client.query(m.down);
        await client.query('DELETE FROM schema_migrations WHERE version = $1', [version]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Rollback of ${version}_${m.name} failed: ${(err as Error).message}`);
      }
      reverted.push(`${m.version}_${m.name}`);
    }
    return reverted;
  });
}

export async function migrationStatus(pool: Pool, dir: string): Promise<MigrationStatus[]> {
  const migrations = loadMigrations(dir);
  return withLock(pool, async (client) => {
    const { rows } = await client.query<{ version: string; applied_at: Date }>(
      'SELECT version, applied_at FROM schema_migrations',
    );
    const applied = new Map(rows.map((r) => [r.version, r.applied_at]));
    return migrations.map((m) => ({
      version: m.version,
      name: m.name,
      applied: applied.has(m.version),
      appliedAt: applied.get(m.version),
    }));
  });
}
