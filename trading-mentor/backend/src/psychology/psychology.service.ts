import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../db/database.service';
import { JournalService } from '../journal/journal.service';
import { SettingsService } from '../settings/settings.service';
import { LongTermProfile, PsychologyScores, buildProfile, computeSnapshot } from './psychology.engine';

export const SNAPSHOT_WINDOW_TRADES = 20;

export interface SnapshotRow extends PsychologyScores {
  snapshotDate: string;
  sampleSize: number;
  details: Record<string, number | null>;
}

@Injectable()
export class PsychologyService {
  constructor(
    private readonly db: DatabaseService,
    private readonly journal: JournalService,
    private readonly settings: SettingsService,
  ) {}

  async refreshForDate(userId: string, date: string): Promise<LongTermProfile | null> {
    const settings = await this.settings.get(userId);
    const hasTrades = (await this.journal.countForDate(userId, date)) > 0;
    if (!hasTrades) {
      await this.db.query('DELETE FROM psychology_snapshots WHERE user_id = $1 AND snapshot_date = $2', [userId, date]);
    } else {
      const window = await this.journal.lastN(userId, date, SNAPSHOT_WINDOW_TRADES);
      const snap = computeSnapshot(window, {
        timezone: settings.timezone,
        accountBalance: settings.accountBalance,
        userLimit: settings.maxTradesPerDay,
      });
      if (snap) await this.storeSnapshot(userId, date, snap);
    }
    return this.rebuildProfile(userId);
  }

  async rebuildAll(userId: string): Promise<LongTermProfile | null> {
    const settings = await this.settings.get(userId);
    const dates = await this.journal.distinctDates(userId);
    const keep = new Set(dates);
    const existing = await this.db.query<{ snapshot_date: string }>('SELECT snapshot_date FROM psychology_snapshots WHERE user_id = $1', [userId]);
    for (const e of existing) {
      if (!keep.has(String(e.snapshot_date))) {
        await this.db.query('DELETE FROM psychology_snapshots WHERE user_id = $1 AND snapshot_date = $2', [userId, e.snapshot_date]);
      }
    }
    for (const date of dates) {
      const window = await this.journal.lastN(userId, date, SNAPSHOT_WINDOW_TRADES);
      const snap = computeSnapshot(window, {
        timezone: settings.timezone,
        accountBalance: settings.accountBalance,
        userLimit: settings.maxTradesPerDay,
      });
      if (snap) await this.storeSnapshot(userId, date, snap);
    }
    return this.rebuildProfile(userId);
  }

  private async storeSnapshot(userId: string, date: string, s: ReturnType<typeof computeSnapshot> & object): Promise<void> {
    await this.db.query(
      `INSERT INTO psychology_snapshots (user_id, snapshot_date, discipline, patience, impulsivity, consistency,
         risk_tolerance, sample_size, details, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now())
       ON CONFLICT (user_id, snapshot_date) DO UPDATE SET discipline = EXCLUDED.discipline, patience = EXCLUDED.patience,
         impulsivity = EXCLUDED.impulsivity, consistency = EXCLUDED.consistency, risk_tolerance = EXCLUDED.risk_tolerance,
         sample_size = EXCLUDED.sample_size, details = EXCLUDED.details, updated_at = now()`,
      [userId, date, s.discipline, s.patience, s.impulsivity, s.consistency, s.riskTolerance, s.sampleSize, JSON.stringify(s.details)],
    );
  }

  async snapshots(userId: string, from?: string, to?: string): Promise<SnapshotRow[]> {
    const rows = await this.db.query(
      `SELECT * FROM psychology_snapshots WHERE user_id = $1 AND ($2::date IS NULL OR snapshot_date >= $2)
         AND ($3::date IS NULL OR snapshot_date <= $3) ORDER BY snapshot_date ASC`,
      [userId, from ?? null, to ?? null],
    );
    return rows.map((r) => ({
      snapshotDate: String(r.snapshot_date),
      discipline: Number(r.discipline),
      patience: Number(r.patience),
      impulsivity: Number(r.impulsivity),
      consistency: Number(r.consistency),
      riskTolerance: Number(r.risk_tolerance),
      sampleSize: r.sample_size,
      details: r.details,
    }));
  }

  async rebuildProfile(userId: string): Promise<LongTermProfile | null> {
    const snaps = await this.snapshots(userId);
    const profile = buildProfile(snaps);
    if (!profile) {
      await this.db.query('DELETE FROM psychology_profiles WHERE user_id = $1', [userId]);
      return null;
    }
    await this.db.query(
      `INSERT INTO psychology_profiles (user_id, discipline, patience, impulsivity, consistency, risk_tolerance,
         risk_label, snapshots_count, trend, insights, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now())
       ON CONFLICT (user_id) DO UPDATE SET discipline = EXCLUDED.discipline, patience = EXCLUDED.patience,
         impulsivity = EXCLUDED.impulsivity, consistency = EXCLUDED.consistency, risk_tolerance = EXCLUDED.risk_tolerance,
         risk_label = EXCLUDED.risk_label, snapshots_count = EXCLUDED.snapshots_count, trend = EXCLUDED.trend,
         insights = EXCLUDED.insights, updated_at = now()`,
      [userId, profile.discipline, profile.patience, profile.impulsivity, profile.consistency, profile.riskTolerance,
        profile.riskLabel, profile.snapshotsCount, JSON.stringify(profile.trend ?? {}), JSON.stringify(profile.insights)],
    );
    return profile;
  }

  async profile(userId: string): Promise<(LongTermProfile & { updatedAt: string }) | null> {
    const r = await this.db.one('SELECT * FROM psychology_profiles WHERE user_id = $1', [userId]);
    if (!r) return null;
    const trend = r.trend && Object.keys(r.trend).length > 0 ? r.trend : null;
    return {
      discipline: Number(r.discipline),
      patience: Number(r.patience),
      impulsivity: Number(r.impulsivity),
      consistency: Number(r.consistency),
      riskTolerance: Number(r.risk_tolerance),
      riskLabel: r.risk_label,
      snapshotsCount: r.snapshots_count,
      trend,
      insights: r.insights,
      updatedAt: (r.updated_at as Date).toISOString(),
    };
  }
}
