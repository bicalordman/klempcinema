import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { loadMigrations } from '../../src/db/migrate';

describe('migration loader', () => {
  it('pairs up/down files in version order for the real migrations', () => {
    const ms = loadMigrations(join(__dirname, '..', '..', 'migrations'));
    expect(ms.map((m) => m.version)).toEqual(['0001', '0002', '0003']);
    for (const m of ms) {
      expect(m.up.length).toBeGreaterThan(50);
      expect(m.down).toMatch(/DROP TABLE/);
      expect(m.checksum).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('rejects a migration without a down file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    writeFileSync(join(dir, '0001_x.up.sql'), 'SELECT 1');
    expect(() => loadMigrations(dir)).toThrow(/both/);
  });

  it('ignores unrelated files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    writeFileSync(join(dir, 'README.md'), 'x');
    expect(loadMigrations(dir)).toEqual([]);
  });
});
