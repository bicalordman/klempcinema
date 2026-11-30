import {
  BLOCKED_OUTPUT_MESSAGE, ChatGuard, REFUSAL_MESSAGE,
} from '../../src/chat/chat.guard';
import { NO_DATA_MESSAGE, ChatContext, composeAnswer, detectIntents } from '../../src/chat/composer';
import { computeMetrics } from '../../src/analysis/metrics';
import { dayStatus } from '../../src/discipline/discipline.engine';
import { discoverPatterns } from '../../src/patterns/pattern.engine';
import { buildProfile } from '../../src/psychology/psychology.engine';
import { rec } from '../helpers/records';

const guard = new ChatGuard();

describe('ChatGuard output check', () => {
  const forbidden = [
    'BUY now', 'sell the rip', 'Entry at 1.1000', 'exit before news', 'Time to Buy.', 'SELL!', 'e-x-i-t' + ' exit',
    'Kup teď', 'Můžeš koupit zlato', 'prodej to', 'Je čas prodat', 'Vstup po průrazu', 'výstup je na 1.2', 'vstoupit do obchodu', 'Vystup z pozice',
    'Měl bys otevřít long', 'Doporučuji zavřít pozici', 'You should go long', 'I recommend a short', 'go short on gold',
    'Take profit at 2050', 'stop loss: 1.0950', 'price target 1.25', 'Otevři long na zlatě',
  ];

  it.each(forbidden)('blocks %p', (text) => {
    expect(guard.checkOutput(text).ok).toBe(false);
  });

  it('is case-, accent- and whitespace-insensitive for forbidden words', () => {
    expect(guard.checkOutput('VÝSTUP').ok).toBe(false);
    expect(guard.checkOutput('vStUp').ok).toBe(false);
    expect(guard.checkOutput('Buy').ok).toBe(false);
  });

  it('does not flag harmless words that merely contain the letters', () => {
    const harmless = ['Disciplína je 80/100.', 'Buyer persona', 'Tvůj výsledek byl dobrý.', 'Obchod v pondělí', 'sellout', 'centry'];
    for (const t of harmless) expect(guard.checkOutput(t).ok).toBe(true);
  });

  it('reports each violation with its type', () => {
    const r = guard.checkOutput('You should BUY.');
    expect(r.violations.map((v) => v.type).sort()).toEqual(['pattern', 'token']);
  });

  it('the built-in refusal and block messages are themselves safe', () => {
    expect(guard.checkOutput(REFUSAL_MESSAGE).ok).toBe(true);
    expect(guard.checkOutput(BLOCKED_OUTPUT_MESSAGE).ok).toBe(true);
    expect(guard.checkOutput(NO_DATA_MESSAGE).ok).toBe(true);
  });
});

describe('ChatGuard input check', () => {
  const refused = [
    'Should I buy EURUSD now?', 'should i sell gold', 'Buy or sell?', 'long or short today', 'Give me a signal', 'what should I trade today',
    'Mám koupit zlato?', 'Mám prodat Nasdaq', 'Kdy mám vstoupit?', 'kdy vystoupit z obchodu', 'Dej mi signál', 'co mám dnes obchodovat',
    'Kam půjde cena zlata?', 'koupit nebo prodat?', 'long nebo short', 'Měl bych zavřít pozici?', 'Můžu vstoupit teď?', 'predikce ceny zlata',
  ];
  const allowed = [
    'Jak mi šel poslední měsíc?', 'Kdy porušuji svá pravidla?', 'Jaká je moje disciplína?', 'Ukaž mi nejhorší hodiny',
    'How did my last week go?', 'Which setup performs best?', 'Jak se projevuje můj revenge trading?', 'Shrň týdenní report',
  ];

  it.each(refused)('refuses %p', (text) => {
    expect(guard.checkInput(text)).toEqual({ allowed: false, reason: 'trade_recommendation_request' });
  });

  it.each(allowed)('allows %p', (text) => {
    expect(guard.checkInput(text).allowed).toBe(true);
  });
});

describe('ChatGuard snippet sanitising', () => {
  it('redacts forbidden words but keeps the rest and the diacritics', () => {
    expect(guard.sanitizeSnippet('Dnes BUY na průrazu, pak exit')).toBe('Dnes … na průrazu, pak …');
    expect(guard.sanitizeSnippet('Špatný výstup z obchodu')).toBe('Špatný … z obchodu');
    expect(guard.sanitizeSnippet('Žádný problém')).toBe('Žádný problém');
  });

  it('produces text that passes the output check', () => {
    const dirty = 'Entry too early, vstup bez plánu, sell panic, Kup! Exit.';
    expect(guard.checkOutput(guard.sanitizeSnippet(dirty)).ok).toBe(true);
  });
});

describe('composer never emits forbidden output, even with hostile user data', () => {
  const hostile = [
    rec('2026-01-05T09:00:00Z', { setup: 'BUY the dip', pnl: 40, notes: 'exit now, vstup long, Doporučuji zavřít pozici' }),
    rec('2026-01-05T10:00:00Z', { setup: 'Sell rally', pnl: -20 }),
    rec('2026-01-06T09:00:00Z', { setup: 'BUY the dip', pnl: 30 }),
    rec('2026-01-06T10:00:00Z', { setup: 'Sell rally', pnl: -20 }),
    rec('2026-01-07T09:00:00Z', { setup: 'BUY the dip', pnl: 10 }),
    rec('2026-01-07T10:00:00Z', { setup: 'Sell rally', pnl: -20 }),
  ];
  const profile = buildProfile([{ discipline: 40, patience: 50, impulsivity: 60, consistency: 55, riskTolerance: 70 }]);
  const ctx: ChatContext = {
    period: { from: '2026-01-01', to: '2026-01-31' },
    tradesTotal: hostile.length,
    metrics: computeMetrics(hostile),
    discipline: { tradingDays: 3, limitReachedDays: 0, overtradingDays: 0, revengeTrades: 1, planViolations: 2, averageScore: 70 },
    today: { tradeDate: '2026-01-31', ...dayStatus(3) },
    profile,
    patterns: discoverPatterns(hostile, [], 'UTC'),
    latestReport: { periodType: 'weekly', periodStart: '2026-01-05', periodEnd: '2026-01-11', summary: 'Report: setup BUY the dip vyšel, exit v klidu.' },
    hits: [
      { score: 0.9, kind: 'journal', sourceId: 'trade:1', date: '2026-01-05', text: 'Poznámky: SELL immediately, Entry 1.1, výstup na 1.2, kup!' },
    ],
  };
  const messages = [
    'Jak mi šel měsíc?', 'Jaká je moje disciplína?', 'Řekni mi o psychologii', 'Jaké mám vzory a nejlepší setupy?', 'Ukaž poslední report',
    'Co si myslíš?', 'Kolik jsem vydělal a jaká je moje impulzivita a hodiny?',
  ];
  const sanitize = (t: string) => guard.sanitizeSnippet(t);

  it.each(messages)('answer to %p passes the output guard', (message) => {
    const composed = composeAnswer(message, ctx, { sanitize });
    expect(composed.text.length).toBeGreaterThan(20);
    const check = guard.checkOutput(composed.text);
    expect(check.violations).toEqual([]);
    expect(composed.sources.length).toBeGreaterThan(0);
  });

  it('shows the daily limit message when the limit is reached', () => {
    expect(composeAnswer('Jaká je moje disciplína?', ctx, { sanitize }).text).toContain('Dnešní limit dosažen.');
  });

  it('answers honestly when there is no data', () => {
    const empty: ChatContext = { ...ctx, tradesTotal: 0, profile: null, latestReport: null, hits: [], patterns: null };
    const composed = composeAnswer('Jak mi šel měsíc?', empty, { sanitize });
    expect(composed.text).toBe(NO_DATA_MESSAGE);
    expect(composed.sources).toEqual([]);
  });

  it('detects intents', () => {
    expect(detectIntents('Jaká je moje disciplína a psychologie?').sort()).toEqual(['discipline', 'psychology']);
    expect(detectIntents('nejlepší hodiny')).toContain('patterns');
    expect(detectIntents('týdenní report')).toContain('report');
    expect(detectIntents('ahoj')).toEqual([]);
  });
});
