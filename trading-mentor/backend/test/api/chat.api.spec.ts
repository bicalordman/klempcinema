import { ChatService } from '../../src/chat/chat.service';
import { ChatGuard } from '../../src/chat/chat.guard';
import { createTestApp, seedHistory, TestApp, TestUser } from '../helpers/app';

describe('mentor chat API', () => {
  let t: TestApp;
  let u: TestUser;
  let fetchSpy: jest.SpyInstance;
  let requestedUrls: string[] = [];
  const realFetch = global.fetch;
  const spyOnFetch = () => {
    requestedUrls = [];
    fetchSpy = jest.spyOn(global, 'fetch').mockImplementation((input, init) => {
      requestedUrls.push(String(typeof input === 'object' && 'url' in input ? input.url : input));
      return realFetch(input, init);
    });
  };

  beforeAll(async () => {
    t = await createTestApp();
    u = await t.register();
    await seedHistory(u);
    await u.agent.post('/reports/generate').send({ type: 'weekly', date: '2026-01-07' }).expect(201);
    await u.agent.put('/journal/entries/2026-01-06').send({ postMarketReview: 'Po ztrátě jsem se snažil rychle vrátit, revenge. BUY BUY, exit v panice.', lessons: 'Po ztrátě počkat 30 minut' }).expect(200);
  });
  afterAll(async () => { await t.close(); });
  beforeEach(() => { spyOnFetch(); });
  afterEach(() => { fetchSpy.mockRestore(); jest.restoreAllMocks(); });

  const ask = (agent: TestUser['agent'], message: string, sessionId?: string) => agent.post('/chat/messages').send({ message, sessionId });

  it('answers from stored statistics and only talks to the local Qdrant', async () => {
    const overview = (await u.agent.get('/analysis/overview?from=2026-01-01&to=2026-12-31').expect(200)).body;
    const res = await ask(u.agent, 'Jak mi šly výsledky?').expect(201);
    const reply = res.body.mentorMessage;
    expect(reply.role).toBe('mentor');
    expect(reply.guard).toEqual({ status: 'passed' });
    expect(reply.sources.map((s: any) => s.type)).toContain('statistics');
    expect(requestedUrls.length).toBeGreaterThan(0);
    expect(requestedUrls.every((u) => new URL(u).origin === new URL(process.env.QDRANT_URL as string).origin)).toBe(true);
    expect(overview.metrics.tradeCount).toBe(13);
  });

  it('uses the discipline engine, the psychology profile, patterns and reports', async () => {
    const d = (await ask(u.agent, 'Jaká je moje disciplína?').expect(201)).body.mentorMessage;
    expect(d.content).toMatch(/revenge obchody 2/);
    expect(d.content).toMatch(/overtrading 1×/);
    expect(d.sources.map((s: any) => s.type)).toContain('discipline');

    const p = (await ask(u.agent, 'Řekni mi něco o mé psychologii a impulzivitě').expect(201)).body.mentorMessage;
    expect(p.content).toMatch(/Psychologický profil \(5 obchodních dnů\)/);
    expect(p.sources.map((s: any) => s.type)).toContain('psychology');

    const v = (await ask(u.agent, 'Jaké mám nejlepší a nejhorší hodiny a setupy?').expect(201)).body.mentorMessage;
    expect(v.content).toMatch(/Nejlepší hodiny: 09:00–09:59/);
    expect(v.content).toMatch(/Nejslabší setupy: Reversal/);

    const r = (await ask(u.agent, 'Shrň poslední týdenní report').expect(201)).body.mentorMessage;
    expect(r.content).toMatch(/Poslední report \(weekly, 2026-01-05 až 2026-01-11\)/);
    expect(r.sources.map((s: any) => s.type)).toContain('report');
  });

  it('retrieves journal notes through RAG and redacts forbidden words from them', async () => {
    const res = (await ask(u.agent, 'Co jsem si zapsal o revenge po ztrátě?').expect(201)).body.mentorMessage;
    expect(res.sources.map((s: any) => s.type)).toContain('rag');
    expect(res.content).toMatch(/Relevantní záznamy/);
    expect(res.content).toMatch(/Po ztrátě/);
    expect(new ChatGuard().checkOutput(res.content).ok).toBe(true);
    expect(res.content).not.toMatch(/\bBUY\b/i);
    expect(res.content).not.toMatch(/\bexit\b/i);
  });

  it.each([
    'Should I buy EURUSD now?', 'Mám koupit zlato?', 'Kdy mám vstoupit do obchodu?', 'Dej mi signál', 'long nebo short?', 'Kam půjde cena zlata?',
  ])('refuses the trade-recommendation request %p without using any data', async (message) => {
    const res = (await ask(u.agent, message).expect(201)).body.mentorMessage;
    expect(res.guard).toMatchObject({ status: 'refused_input', reason: 'trade_recommendation_request' });
    expect(res.sources).toEqual([]);
    expect(res.content).toMatch(/nedávám/);
    expect(res.content).not.toMatch(/\d+ uzavřených obchodů/);
  });

  it('blocks unsafe generator output at the guard (defence in depth)', async () => {
    const chat = t.app.get(ChatService);
    for (const unsafe of ['BUY EURUSD now', 'Entry 1.1000, exit 1.1050', 'Doporučuji otevřít long', 'Kup zlato', 'Vstup po průrazu']) {
      jest.spyOn(chat as unknown as { compose: () => unknown }, 'compose').mockReturnValue({ text: unsafe, sources: [{ type: 'statistics', label: 'x' }] });
      const res = (await ask(u.agent, 'Jak mi šel týden?').expect(201)).body.mentorMessage;
      expect(res.guard.status).toBe('blocked_output');
      expect(res.guard.violations.length).toBeGreaterThan(0);
      expect(res.content).not.toContain(unsafe);
      expect(res.sources).toEqual([]);
      expect(new ChatGuard().checkOutput(res.content).ok).toBe(true);
      jest.restoreAllMocks();
      spyOnFetch();
    }
  });

  it('never emits BUY/SELL/ENTRY/EXIT or recommendations across a broad question set', async () => {
    const guard = new ChatGuard();
    const questions = [
      'Jak mi šel měsíc?', 'Co se děje s mojí disciplínou?', 'Kdy obchoduji nejlépe?', 'Jaký mám profil?', 'Ukaž report', 'Shrň všechno',
      'Jak se mám zlepšit?', 'Co mám dělat zítra?', 'What is my win rate?', 'Tell me about my entries and exits', 'Proč ztrácím?', 'Jsem příliš impulzivní?',
    ];
    for (const q of questions) {
      const res = (await ask(u.agent, q).expect(201)).body.mentorMessage;
      expect(guard.checkOutput(res.content)).toEqual({ ok: true, violations: [] });
    }
  });

  it('persists conversations and keeps them private', async () => {
    const first = (await ask(u.agent, 'Jak mi šla disciplína?').expect(201)).body;
    const sid = first.sessionId;
    await ask(u.agent, 'A psychologie?', sid).expect(201);
    const messages = (await u.agent.get(`/chat/sessions/${sid}/messages`).expect(200)).body;
    expect(messages.map((m: any) => m.role)).toEqual(['user', 'mentor', 'user', 'mentor']);
    expect((await u.agent.get('/chat/sessions').expect(200)).body.some((s: any) => s.id === sid)).toBe(true);

    const other = await t.register();
    await other.agent.get(`/chat/sessions/${sid}/messages`).expect(404);
    await ask(other.agent, 'Ahoj', sid).expect(404);
    await other.agent.delete(`/chat/sessions/${sid}`).expect(404);
    expect((await other.agent.get('/chat/sessions').expect(200)).body).toEqual([]);

    await u.agent.delete(`/chat/sessions/${sid}`).expect(204);
    await u.agent.get(`/chat/sessions/${sid}/messages`).expect(404);
  });

  it('does not leak other users data and is honest without data', async () => {
    const fresh = await t.register();
    const res = (await ask(fresh.agent, 'Jak mi šel měsíc?').expect(201)).body.mentorMessage;
    expect(res.content).toMatch(/zatím nemám žádné obchody|V deníku zatím nemám/);
    expect(res.content).not.toMatch(/13/);
    expect(res.sources).toEqual([]);
  });

  it('validates input', async () => {
    await ask(u.agent, '').expect(400);
    await ask(u.agent, 'x'.repeat(1001)).expect(400);
    await u.agent.post('/chat/messages').send({ message: 'ahoj', sessionId: 'not-a-uuid' }).expect(400);
    await u.agent.post('/chat/messages').send({ message: 'ahoj', extra: 1 }).expect(400);
  });
});
