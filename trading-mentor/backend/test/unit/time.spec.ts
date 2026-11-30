import { addDays, diffDays, isIsoDate, isValidTimezone, isoWeekday, localParts, monthRange, tradeDateOf, weekRange } from '../../src/common/time';

describe('time helpers', () => {
  it('derives the trade date in the user timezone', () => {
    expect(tradeDateOf(new Date('2026-01-05T23:30:00Z'), 'Europe/Prague')).toBe('2026-01-06');
    expect(tradeDateOf(new Date('2026-01-05T23:30:00Z'), 'UTC')).toBe('2026-01-05');
    expect(tradeDateOf(new Date('2026-01-05T03:00:00Z'), 'America/New_York')).toBe('2026-01-04');
  });

  it('returns hour and ISO weekday in the timezone', () => {
    expect(localParts(new Date('2026-01-05T09:15:00Z'), 'Europe/Prague')).toEqual({ date: '2026-01-05', hour: 10, minute: 15, weekday: 1 });
    expect(localParts(new Date('2026-07-05T09:15:00Z'), 'Europe/Prague').hour).toBe(11);
    expect(localParts(new Date('2026-01-11T12:00:00Z'), 'UTC').weekday).toBe(7);
  });

  it('computes week and month ranges', () => {
    expect(weekRange('2026-01-07')).toEqual({ start: '2026-01-05', end: '2026-01-11' });
    expect(weekRange('2026-01-11')).toEqual({ start: '2026-01-05', end: '2026-01-11' });
    expect(monthRange('2026-02-10')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(monthRange('2028-02-10').end).toBe('2028-02-29');
  });

  it('validates dates and timezones and does date math', () => {
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('26-02-28')).toBe(false);
    expect(isValidTimezone('Europe/Prague')).toBe(true);
    expect(isValidTimezone('Mars/Base')).toBe(false);
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(isoWeekday('2026-01-05')).toBe(1);
    expect(diffDays('2026-01-01', '2026-01-31')).toBe(30);
  });
});
