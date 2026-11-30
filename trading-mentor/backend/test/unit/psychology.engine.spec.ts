import {
  PROFILE_ALPHA, buildProfile, computeSnapshot, computeTrend, foldProfile, riskLabelOf,
} from '../../src/psychology/psychology.engine';
import { rec } from '../helpers/records';

const ctx = { timezone: 'UTC', accountBalance: 10000, userLimit: 3 };

function calmWindow(n: number) {
  return Array.from({ length: n }, (_, i) => rec(`2026-01-${String(5 + i).padStart(2, '0')}T09:00:00Z`, { size: 1, riskAmount: 50 }));
}

function chaoticWindow() {
  const out = [];
  for (let d = 0; d < 4; d++) {
    const day = `2026-01-${String(5 + d).padStart(2, '0')}`;
    for (let i = 0; i < 5; i++) {
      out.push(
        rec(`${day}T${String(9 + i).padStart(2, '0')}:${String(i * 5).padStart(2, '0')}:00Z`, {
          pnl: -20,
          size: 1 + i * 2,
          riskAmount: null,
          followedPlan: false,
          confidence: 1,
          emotionBefore: 'revenge',
          openedAt: new Date(`${day}T09:${String(i * 6).padStart(2, '0')}:00Z`),
          closedAt: new Date(`${day}T09:${String(i * 6 + 3).padStart(2, '0')}:00Z`),
        }),
      );
    }
  }
  return out;
}

describe('psychology engine', () => {
  it('returns null without trades', () => {
    expect(computeSnapshot([], ctx)).toBeNull();
  });

  it('keeps every score within 0..100', () => {
    for (const s of [computeSnapshot(calmWindow(12), ctx), computeSnapshot(chaoticWindow(), ctx)]) {
      for (const v of [s!.discipline, s!.patience, s!.impulsivity, s!.consistency, s!.riskTolerance]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
    }
  });

  it('scores a calm, planned trader better than a chaotic one', () => {
    const calm = computeSnapshot(calmWindow(12), ctx)!;
    const chaos = computeSnapshot(chaoticWindow(), ctx)!;
    expect(calm.discipline).toBeGreaterThan(chaos.discipline + 40);
    expect(calm.patience).toBeGreaterThan(chaos.patience);
    expect(calm.impulsivity).toBeLessThan(chaos.impulsivity);
    expect(calm.consistency).toBeGreaterThan(chaos.consistency);
    expect(chaos.details.revengeRate).toBeGreaterThan(0);
    expect(chaos.details.noRiskRate).toBe(1);
  });

  it('shrinks small samples toward neutral 50', () => {
    const one = computeSnapshot(calmWindow(1), ctx)!;
    const many = computeSnapshot(calmWindow(12), ctx)!;
    expect(Math.abs(one.discipline - 50)).toBeLessThan(Math.abs(many.discipline - 50));
    expect(one.sampleSize).toBe(1);
  });

  it('derives risk tolerance from planned risk as % of the account', () => {
    const low = computeSnapshot(calmWindow(12).map((t) => ({ ...t, riskAmount: 10 })), ctx)!; // 0.1%
    const high = computeSnapshot(calmWindow(12).map((t) => ({ ...t, riskAmount: 300 })), ctx)!; // 3%
    expect(low.riskTolerance).toBeLessThan(high.riskTolerance);
    expect(riskLabelOf(low.riskTolerance)).not.toBe('aggressive');
    expect(riskLabelOf(high.riskTolerance)).toBe('aggressive');
    expect(riskLabelOf(10)).toBe('conservative');
    expect(riskLabelOf(50)).toBe('moderate');
  });

  it('penalises size escalation after losses in risk tolerance', () => {
    const day = '2026-01-05';
    const steady = [
      rec(`${day}T09:00:00Z`, { pnl: -10, size: 1 }),
      rec(`${day}T10:00:00Z`, { pnl: -10, size: 1 }),
      rec(`${day}T11:00:00Z`, { pnl: -10, size: 1 }),
    ];
    const escalating = [
      rec(`${day}T09:00:00Z`, { pnl: -10, size: 1 }),
      rec(`${day}T10:00:00Z`, { pnl: -10, size: 2 }),
      rec(`${day}T11:00:00Z`, { pnl: -10, size: 4 }),
    ];
    expect(computeSnapshot(escalating, ctx)!.details.escalationRate).toBe(1);
    expect(computeSnapshot(steady, ctx)!.details.escalationRate).toBe(0);
  });

  describe('long-term profile', () => {
    const snap = (d: number, i = 100 - d) => ({ discipline: d, patience: d, impulsivity: i, consistency: d, riskTolerance: 50 });

    it('folds snapshots with an exponential moving average', () => {
      const p = foldProfile([snap(40), snap(80)])!;
      expect(p.discipline).toBeCloseTo(40 * (1 - PROFILE_ALPHA) + 80 * PROFILE_ALPHA, 2);
      expect(foldProfile([])).toBeNull();
      expect(foldProfile([snap(70)])!.discipline).toBe(70);
    });

    it('is idempotent for the same snapshot sequence', () => {
      const seq = [snap(30), snap(50), snap(70), snap(90)];
      expect(foldProfile(seq)).toEqual(foldProfile(seq));
    });

    it('detects improving and declining trends (impulsivity inverted)', () => {
      const improving = computeTrend([snap(30), snap(32), snap(35), snap(38), snap(40), snap(70), snap(72), snap(75), snap(78), snap(80)])!;
      expect(improving.direction.discipline).toBe('improving');
      expect(improving.direction.impulsivity).toBe('improving');
      const declining = computeTrend([snap(80), snap(80), snap(80), snap(80), snap(80), snap(40), snap(40), snap(40), snap(40), snap(40)])!;
      expect(declining.direction.discipline).toBe('declining');
      expect(computeTrend([snap(50), snap(50)])).toBeNull();
    });

    it('builds a profile with insights and a caveat for tiny histories', () => {
      const profile = buildProfile([snap(30)])!;
      expect(profile.snapshotsCount).toBe(1);
      expect(profile.insights.join(' ')).toMatch(/orientační/);
      expect(profile.insights.join(' ')).toMatch(/Disciplína je nízká/);
      expect(buildProfile([])).toBeNull();
    });
  });
});
