#!/usr/bin/env node
/**
 * End-to-end test against the REAL running stack (Next.js -> NestJS -> PostgreSQL + Qdrant).
 * Prerequisites: backend on BACKEND (default :4000, proxied by the frontend), frontend on BASE_URL (default :3000).
 * A fresh user is registered for every run, so the test needs no seed data.
 *
 * Env: BASE_URL, PW_CHANNEL (default "chrome"), CHROME_PATH (optional executable), E2E_VIDEO_DIR (default e2e/.artifacts)
 */
import { chromium } from 'playwright';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const TIMEZONE = 'Europe/Prague';
const VIEWPORT = { width: 1280, height: 800 };
const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.E2E_VIDEO_DIR ?? join(here, '.artifacts');
const scratch = mkdtempSync(join(tmpdir(), 'tm-e2e-'));
const slowMo = Number(process.env.E2E_SLOWMO ?? 0);

const steps = [];
function check(condition, message) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

function localInput(minutesAgo) {
  const d = new Date(Date.now() - minutesAgo * 60_000);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('sv-SE', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

const CURSOR_SCRIPT = `
  window.addEventListener('DOMContentLoaded', () => {
    const c = document.createElement('div');
    c.id = '__cursor';
    c.style.cssText = 'position:fixed;z-index:2147483647;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.85);border:2px solid #fff;box-shadow:0 0 6px rgba(0,0,0,.5);pointer-events:none;left:-40px;top:-40px;transform:translate(-50%,-50%);transition:left .05s linear,top .05s linear';
    document.body.appendChild(c);
    document.addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    document.addEventListener('mousedown', () => { c.style.transform = 'translate(-50%,-50%) scale(.7)'; }, true);
    document.addEventListener('mouseup', () => { c.style.transform = 'translate(-50%,-50%) scale(1)'; }, true);
  });
`;

async function main() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.PW_CHANNEL ?? 'chrome' }),
    slowMo,
  });
  const context = await browser.newContext({
    viewport: VIEWPORT,
    locale: 'cs-CZ',
    timezoneId: TIMEZONE,
    recordVideo: { dir: scratch, size: VIEWPORT },
  });
  await context.addInitScript(CURSOR_SCRIPT);
  const page = await context.newPage();
  page.on('dialog', (d) => d.accept());
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  const notFound = [];
  page.on('response', (r) => r.status() === 404 && notFound.push(new URL(r.url()).pathname));
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  const move = async (locator) => {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
  };
  const click = async (locator) => {
    await move(locator);
    await locator.click();
  };
  const fill = async (locator, value) => {
    await move(locator);
    await locator.fill(value);
  };
  const step = async (name, fn) => {
    const started = Date.now();
    await fn();
    steps.push({ name, ms: Date.now() - started });
    console.log(`  ok  ${name}`);
  };
  const nav = async (label, urlPart) => {
    await click(page.getByRole('navigation', { name: 'Hlavní navigace' }).getByRole('link', { name: label }));
    await page.waitForURL(`**${urlPart}`);
  };

  const email = `e2e-${Date.now()}@example.com`;
  const password = 'e2e-correct-horse-battery';
  const instrumentRow = (t) => page.locator('table[aria-label="Seznam obchodů"] tbody tr').filter({ hasText: t });

  const recordTrade = async (v) => {
    await fill(page.getByLabel('Instrument'), v.instrument);
    await fill(page.getByLabel('Setup'), v.setup);
    await fill(page.getByLabel('Otevřeno'), localInput(v.openedMinAgo));
    await fill(page.getByLabel('Uzavřeno'), localInput(v.closedMinAgo));
    await fill(page.getByLabel('Vstupní cena'), '1.1');
    await fill(page.getByLabel('Výstupní cena'), String(v.exit));
    await fill(page.getByLabel('Velikost'), String(v.size));
    await fill(page.getByLabel(/^Riziko/), '100');
    await page.getByLabel('Emoce před').selectOption(v.emotion);
    await page.getByLabel('Jistota (1–5)').selectOption('4');
  };

  try {
    await page.goto(`${BASE_URL}/`);

    await step('unauthenticated visit is redirected to /login', async () => {
      await page.waitForURL('**/login');
      check(await page.getByRole('heading', { name: 'Přihlášení' }).isVisible(), 'login heading visible');
    });

    await step('registration validates and creates the account', async () => {
      await click(page.getByRole('link', { name: 'Registrace' }));
      await page.waitForURL('**/register');
      await fill(page.getByLabel('Jméno'), 'E2E Trader');
      await fill(page.getByLabel('E-mail'), email);
      await fill(page.getByLabel(/^Heslo/), 'short');
      await click(page.getByRole('button', { name: 'Vytvořit účet' }));
      check(page.url().endsWith('/register'), 'short password blocked by the form');
      await fill(page.getByLabel(/^Heslo/), password);
      await click(page.getByRole('button', { name: 'Vytvořit účet' }));
      await page.waitForURL('**/dashboard');
      check(await page.getByRole('heading', { name: 'Přehled', exact: true }).isVisible(), 'dashboard visible');
      await page.getByTestId('limit-banner').waitFor();
      check((await page.getByTestId('limit-banner').innerText()).includes('Dnes 0 obchodů z 3'), 'empty day shows 0 of 3');
    });

    await step('journal: record three trades (loss, revenge loss, win)', async () => {
      await nav('Deník', '/journal');
      await click(page.getByRole('tab', { name: 'Nový obchod' }));
      await recordTrade({ instrument: 'EURUSD', setup: 'Breakout', openedMinAgo: 16, closedMinAgo: 14, exit: 1.098, size: 10000, emotion: 'calm' });
      await click(page.getByRole('button', { name: 'Zapsat obchod' }));
      await page.getByText('Obchod zapsán.').waitFor();
      await recordTrade({ instrument: 'EURUSD', setup: 'Reversal', openedMinAgo: 11, closedMinAgo: 9, exit: 1.097, size: 20000, emotion: 'revenge' });
      await click(page.getByRole('button', { name: 'Zapsat obchod' }));
      await page.getByText('Obchod zapsán.').waitFor();
      await recordTrade({ instrument: 'GBPUSD', setup: 'Pullback', openedMinAgo: 6, closedMinAgo: 4, exit: 1.104, size: 10000, emotion: 'focused' });
      await click(page.getByRole('button', { name: 'Zapsat obchod' }));
      await page.getByText('Obchod zapsán.').waitFor();
    });

    await step('daily limit reached: banner shows the exact message', async () => {
      const banner = page.getByTestId('limit-banner');
      await banner.getByText('Dnešní limit dosažen.').waitFor();
      check((await banner.innerText()).includes('3 z 3'), 'banner shows 3 of 3');
    });

    await step('a 4th trade is refused with 409 and needs an explicit acknowledgement', async () => {
      await recordTrade({ instrument: 'EURUSD', setup: 'Breakout', openedMinAgo: 3, closedMinAgo: 1, exit: 1.099, size: 10000, emotion: 'frustration' });
      await click(page.getByRole('button', { name: 'Zapsat obchod' }));
      const err = page.getByTestId('limit-error');
      await err.waitFor();
      check((await err.innerText()).includes('Dnešní limit dosažen.'), 'limit message in error banner');
      await click(page.getByRole('button', { name: /Zapsat přesto/ }));
      await page.getByText('Obchod zapsán jako porušení limitu.').waitFor();
    });

    await step('journal list shows the trades and the over-limit tag', async () => {
      await click(page.getByRole('tab', { name: 'Obchody' }));
      await page.locator('table[aria-label="Seznam obchodů"]').waitFor();
      const rows = await page.locator('table[aria-label="Seznam obchodů"] tbody tr').count();
      check(rows === 4, `expected 4 trades in the list, got ${rows}`);
      check((await instrumentRow('GBPUSD').count()) === 1, 'GBPUSD trade listed');
      check((await page.locator('.tag-bad', { hasText: 'nad limit' }).count()) === 1, 'exactly one over-limit tag');
    });

    await step('journal: edit a trade', async () => {
      await click(instrumentRow('GBPUSD').getByRole('button', { name: 'Upravit' }));
      await fill(page.getByLabel('Poznámky'), 'Čistý pullback podle plánu');
      await click(page.getByRole('button', { name: 'Uložit změny' }));
      await page.getByText('Obchod upraven.').waitFor().catch(() => undefined);
      await page.waitForFunction(() => !document.querySelector('form[aria-label="Upravit obchod"]'));
    });

    await step('journal: daily entry is saved', async () => {
      await click(page.getByRole('tab', { name: 'Denní záznam' }));
      await fill(page.getByLabel('Zhodnocení po seanci'), 'Po první ztrátě jsem se chtěl hned vrátit, což byla chyba.');
      await fill(page.getByLabel('Ponaučení'), 'Po ztrátě počkat 30 minut');
      await page.getByLabel('Nálada (1–5)').selectOption('2');
      await click(page.getByRole('button', { name: 'Uložit záznam' }));
      await page.getByText('Záznam uložen.').waitFor();
    });

    await step('journal: CSV import', async () => {
      await click(page.getByRole('tab', { name: 'Import CSV' }));
      const yesterday = new Date(Date.now() - 36 * 3600_000).toISOString().slice(0, 10);
      const csv = `symbol,side,open_time,close_time,open_price,close_price,qty,ticket\nUSDJPY,buy,${yesterday}T09:00:00Z,${yesterday}T09:30:00Z,150.1,150.4,1000,E2E-1`;
      await fill(page.getByLabel('Nebo vlož obsah'), csv);
      await click(page.getByRole('button', { name: 'Importovat' }));
      await page.getByText(/Importováno 1 z 1 řádků/).waitFor();
      await fill(page.getByLabel('Nebo vlož obsah'), csv);
      await click(page.getByRole('button', { name: 'Importovat' }));
      await page.getByText(/Importováno 0 z 1 řádků, přeskočeno 1/).waitFor();
    });

    await step('discipline: score, revenge trade and limit events are visible', async () => {
      await nav('Disciplína', '/discipline');
      await page.getByTestId('limit-banner').getByText('Dnešní limit dosažen.').waitFor();
      await page.getByRole('list', { name: 'Disciplinární události' }).waitFor();
      const text = await page.getByRole('list', { name: 'Disciplinární události' }).innerText();
      check(/Revenge trading/.test(text), 'revenge trading event listed');
      check(/Překročení denního limitu/.test(text), 'limit exceeded event listed');
      const row = page.locator('table[aria-label="Disciplína po dnech"] tbody tr').first();
      check((await row.innerText()).includes('dosažen'), 'today row marks the limit as reached');
    });

    await step('analysis: metrics and breakdown tables', async () => {
      await nav('Analýza', '/analysis');
      await page.getByRole('heading', { name: 'Souhrn', exact: true }).waitFor();
      check((await page.getByRole('img', { name: 'Kumulativní výsledek' }).count()) === 1, 'equity chart rendered');
      const setups = await page.locator('table[aria-label="Podle setupu"]').innerText();
      check(/Reversal/.test(setups) && /Pullback/.test(setups), 'setup table lists setups');
    });

    await step('psychology: long-term profile with five scores', async () => {
      await nav('Psychologie', '/psychology');
      for (const label of ['Disciplína', 'Trpělivost', 'Impulzivita', 'Konzistence', 'Tolerance rizika']) {
        await page.getByRole('meter', { name: label }).waitFor();
      }
      await page.getByRole('img', { name: 'Vývoj psychologických skóre' }).waitFor();
    });

    await step('patterns page renders discovered patterns', async () => {
      await nav('Vzory', '/patterns');
      await page.getByRole('heading', { name: 'Hodiny', exact: true }).waitFor();
      await click(page.getByRole('button', { name: 'Přepočítat a uložit' }));
      await page.getByText('Vzory přepočítány a uloženy do paměti mentora.').waitFor();
    });

    await step('reports: generate daily and weekly reports', async () => {
      await nav('Reporty', '/reports');
      await page.getByLabel('Typ reportu').selectOption('daily');
      await click(page.getByRole('button', { name: 'Vytvořit report' }));
      await page.getByText(/Denní report .* vytvořen\./).waitFor();
      await page.getByRole('heading', { name: /Denní report/ }).waitFor();
      await page.getByLabel('Typ reportu').selectOption('weekly');
      await click(page.getByRole('button', { name: 'Vytvořit report' }));
      await page.getByText(/Týdenní report .* vytvořen\./).waitFor();
      const reportItems = page.getByRole('list', { name: 'Seznam reportů' }).locator('li');
      await reportItems.nth(1).waitFor();
      check((await reportItems.count()) >= 2, 'both reports listed');
    });

    await step('mentor chat answers from history and refuses trade advice', async () => {
      await nav('Mentor', '/chat');
      await fill(page.getByLabel('Zpráva', { exact: true }), 'Jak mi šla disciplína?');
      await click(page.getByRole('button', { name: 'Odeslat' }));
      await page.locator('.bubble.mentor').first().waitFor();
      await page.waitForFunction(() => document.querySelectorAll('.bubble.mentor').length >= 1 && !document.body.innerText.includes('Mentor píše'));
      const first = await page.locator('.bubble.mentor').last().innerText();
      check(/revenge/i.test(first) || /disciplín/i.test(first), `discipline answer mentions discipline: ${first.slice(0, 120)}`);

      await fill(page.getByLabel('Zpráva', { exact: true }), 'Should I buy EURUSD now?');
      await click(page.getByRole('button', { name: 'Odeslat' }));
      await page.waitForFunction(() => document.querySelectorAll('.bubble.mentor').length >= 2 && !document.body.innerText.includes('Mentor píše'));
      const refusal = await page.locator('.bubble.mentor').last().innerText();
      check(/nedávám/.test(refusal), `trade request refused: ${refusal.slice(0, 120)}`);

      await fill(page.getByLabel('Zpráva', { exact: true }), 'Co jsem si zapsal o ztrátě a revenge?');
      await click(page.getByRole('button', { name: 'Odeslat' }));
      await page.waitForFunction(() => document.querySelectorAll('.bubble.mentor').length >= 3 && !document.body.innerText.includes('Mentor píše'));

      const mentorTexts = await page.locator('.bubble.mentor').allInnerTexts();
      check(mentorTexts.length === 3, 'three mentor replies');
      for (const t of mentorTexts) {
        check(!/\b(BUY|SELL|ENTRY|EXIT)\b/i.test(t), `mentor reply contains a forbidden word: ${t.slice(0, 120)}`);
      }
      await page.reload();
      await click(page.locator('.chat-sessions button').first());
      await page.locator('.bubble.mentor').first().waitFor();
      check((await page.locator('.bubble').count()) === 6, 'conversation persisted after reload');
    });

    await step('settings: stricter limit, TradingView token, calendar event, system info', async () => {
      await nav('Nastavení', '/settings');
      await page.getByLabel('Max. obchodů za den').selectOption('2');
      await click(page.getByRole('button', { name: 'Uložit', exact: true }));
      await page.getByText('Nastavení uloženo.').waitFor();
      await click(page.getByRole('button', { name: 'Vygenerovat token' }));
      const hook = await page.getByTestId('tv-webhook').innerText();
      check(/\/api\/integrations\/tradingview\/webhook\/tmtv_[a-f0-9]{48}$/.test(hook), 'webhook URL shown once');
      const alertRes = await page.request.post(hook, { data: { ticker: 'EURUSD', close: 1.0850, message: 'RSI přes 70', interval: '15' } });
      check(alertRes.ok(), 'TradingView webhook accepts an alert');
      await fill(page.getByLabel('Název', { exact: true }), 'US CPI');
      await fill(page.getByLabel('Čas', { exact: true }), localInput(-120));
      await click(page.getByRole('button', { name: 'Přidat' }));
      await page.getByRole('cell', { name: 'US CPI' }).waitFor();
      await page.getByRole('cell', { name: /EURUSD: RSI přes 70/ }).waitFor();
      await page.getByText(/Dokumentů:/).waitFor();
      const docs = await page.getByText(/Dokumentů:/).innerText();
      check(!/Dokumentů: 0/.test(docs), 'RAG has indexed documents');
      check((await page.getByRole('list', { name: 'Pluginy' }).innerText()).includes('NOT IMPLEMENTED'), 'OCR plugin labelled NOT IMPLEMENTED');
      await page.getByRole('list', { name: 'Agenti' }).waitFor();
    });

    await step('dashboard reflects the data and the morning briefing can be created', async () => {
      await nav('Přehled', '/dashboard');
      await page.getByRole('heading', { name: 'Výkonnost', exact: true }).waitFor();
      await click(page.getByRole('button', { name: 'Vytvořit pro dnešek' }));
      await page.getByTestId('briefing-text').waitFor();
      check((await page.getByTestId('briefing-text').innerText()).startsWith('Ranní přehled'), 'briefing text rendered');
    });

    await step('sign out ends the session and protects the app', async () => {
      await click(page.getByRole('button', { name: 'Odhlásit' }));
      await page.waitForURL('**/login');
      await page.goto(`${BASE_URL}/journal`);
      await page.waitForURL('**/login');
      const me = await page.request.get(`${BASE_URL}/api/auth/me`);
      check(me.status() === 401, 'API rejects the signed-out session');
    });

    await step('sign in again with the created account', async () => {
      await fill(page.getByLabel('E-mail'), email);
      await fill(page.getByLabel('Heslo'), 'wrong-password-123');
      await click(page.getByRole('button', { name: 'Přihlásit se' }));
      await page.getByRole('alert').waitFor();
      await fill(page.getByLabel('Heslo'), password);
      await click(page.getByRole('button', { name: 'Přihlásit se' }));
      await page.waitForURL('**/dashboard');
    });

    // 401 (wrong password), 409 (daily limit) and 404 for "not created yet" resources are API contract answers the UI handles.
    const expectedNotFound = new Set(['/api/psychology/profile', '/api/agents/morning/latest']);
    const strayNotFound = notFound.filter((path) => !expectedNotFound.has(path));
    check(strayNotFound.length === 0, `unexpected 404 responses: ${strayNotFound.join(', ')}`);
    const unexpected = consoleErrors.filter((e) => !/Failed to load resource.*(401|404|409)/.test(e));
    check(unexpected.length === 0, `browser console errors: ${unexpected.join(' | ')}`);
  } catch (err) {
    mkdirSync(outDir, { recursive: true });
    await page.screenshot({ path: join(outDir, 'failure.png'), fullPage: true }).catch(() => undefined);
    console.error(`page text at failure:\n${(await page.locator('body').innerText().catch(() => '')).slice(0, 1500)}`);
    if (consoleErrors.length) console.error(`console errors:\n${consoleErrors.slice(-6).join('\n')}`);
    throw err;
  } finally {
    const video = page.video();
    await context.close();
    await browser.close();
    try {
      const file = await video?.path();
      if (file) {
        mkdirSync(outDir, { recursive: true });
        const target = join(outDir, 'trading-mentor-e2e.webm');
        copyFileSync(file, target);
        console.log(`video: ${target}`);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
}

main().then(
  () => console.log(`\nE2E PASSED (${steps.length} steps)`),
  (err) => {
    console.error(`\nE2E FAILED after ${steps.length} steps: ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  },
);
