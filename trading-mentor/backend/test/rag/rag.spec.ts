import { randomUUID } from 'crypto';
import { APP_CONFIG, AppConfig } from '../../src/config/config';
import { chunkText, MAX_CHUNK_CHARS } from '../../src/rag/chunker';
import { HashingEmbedder } from '../../src/rag/embedder';
import { pointId, QdrantStore } from '../../src/rag/qdrant.store';
import { RagIndexer } from '../../src/rag/rag.indexer';
import { RagDocument, RagService } from '../../src/rag/rag.service';
import { createTestApp, seedHistory, TestApp } from '../helpers/app';

describe('RAG on Qdrant', () => {
  let t: TestApp;
  let rag: RagService;
  let store: QdrantStore;
  let userA: string;
  let userB: string;

  const doc = (userId: string, o: Partial<RagDocument> & Pick<RagDocument, 'sourceId' | 'text'>): RagDocument => ({ userId, kind: 'journal', date: '2026-01-05', ...o });

  beforeAll(async () => {
    t = await createTestApp();
    rag = t.app.get(RagService);
    store = t.app.get(QdrantStore);
    userA = (await t.register()).id;
    userB = (await t.register()).id;
  });
  afterAll(async () => {
    await t.close();
  });

  describe('chunking', () => {
    it('keeps short text in one chunk, splits long text on sentences and never exceeds the limit', () => {
      expect(chunkText('Krátký text.')).toEqual(['Krátký text.']);
      expect(chunkText('   \n ')).toEqual([]);
      const long = Array.from({ length: 60 }, (_, i) => `Věta číslo ${i} popisuje obchod s dostatečnou délkou textu.`).join(' ');
      const chunks = chunkText(long);
      expect(chunks.length).toBeGreaterThan(1);
      expect(chunks.every((c) => c.length <= MAX_CHUNK_CHARS)).toBe(true);
      expect(chunks.join(' ')).toBe(long);
      expect(chunkText('x'.repeat(MAX_CHUNK_CHARS * 2 + 5)).map((c) => c.length)).toEqual([MAX_CHUNK_CHARS, MAX_CHUNK_CHARS, 5]);
    });
  });

  describe('indexing', () => {
    it('stores a document in Qdrant with deterministic ids and a ledger row', async () => {
      const r = await rag.indexDocument(doc(userA, { sourceId: 'trade:1', text: 'Obchod EURUSD Breakout, zisk, klid před obchodem.' }));
      expect(r).toEqual({ status: 'indexed', chunks: 1 });
      const ledger = await t.db.one<{ point_ids: string[]; chunk_count: number }>('SELECT point_ids, chunk_count FROM rag_documents WHERE user_id = $1 AND source_id = $2', [userA, 'trade:1']);
      expect(ledger?.point_ids).toEqual([pointId(userA, 'journal', 'trade:1', 0)]);
      expect((await rag.stats(userA)).points).toBe(1);
    });

    it('skips unchanged content and re-indexes changed content without leaving stale points', async () => {
      const d = doc(userA, { sourceId: 'entry:chunky', text: Array.from({ length: 50 }, (_, i) => `Zápis číslo ${i} z deníku obsahuje detaily seance a emocí.`).join(' ') });
      const first = await rag.indexDocument(d);
      expect(first.status).toBe('indexed');
      expect(first.chunks).toBeGreaterThan(1);
      expect((await rag.indexDocument(d)).status).toBe('unchanged');
      const before = (await rag.stats(userA)).points;

      const shrunk = await rag.indexDocument({ ...d, text: 'Krátký nový zápis.' });
      expect(shrunk).toEqual({ status: 'indexed', chunks: 1 });
      expect((await rag.stats(userA)).points).toBe(before - first.chunks + 1);
      const hits = await rag.search(userA, 'Zápis číslo 7 z deníku obsahuje detaily seance', { minScore: 0.01, limit: 20 });
      expect(hits.some((h) => h.sourceId === 'entry:chunky' && h.text.includes('Zápis číslo'))).toBe(false);
    });

    it('re-indexes when only the date changes', async () => {
      await rag.indexDocument(doc(userA, { sourceId: 'trade:dated', text: 'Obchod na přesunutém datu.' }));
      expect((await rag.indexDocument(doc(userA, { sourceId: 'trade:dated', text: 'Obchod na přesunutém datu.', date: '2026-01-06' }))).status).toBe('indexed');
      const hits = await rag.search(userA, 'přesunutém datu', { fromDate: '2026-01-06', toDate: '2026-01-06' });
      expect(hits[0]?.sourceId).toBe('trade:dated');
    });

    it('removes a document when its text becomes empty and on explicit delete', async () => {
      await rag.indexDocument(doc(userA, { sourceId: 'entry:tmp', text: 'Dočasný zápis o inflaci.' }));
      expect((await rag.indexDocument(doc(userA, { sourceId: 'entry:tmp', text: '   ' }))).status).toBe('removed');
      expect(await t.db.one('SELECT 1 FROM rag_documents WHERE user_id = $1 AND source_id = $2', [userA, 'entry:tmp'])).toBeNull();

      await rag.indexDocument(doc(userA, { sourceId: 'entry:tmp2', text: 'Druhý dočasný zápis o inflaci.' }));
      await rag.deleteDocument(userA, 'journal', 'entry:tmp2');
      const hits = await rag.search(userA, 'dočasný zápis o inflaci', { minScore: 0.01, limit: 20 });
      expect(hits.some((h) => h.sourceId === 'entry:tmp2')).toBe(false);
      await expect(rag.deleteDocument(userA, 'journal', 'does-not-exist')).resolves.toBeUndefined();
    });
  });

  describe('retrieval', () => {
    beforeAll(async () => {
      const u = userB;
      await rag.indexDocument({ userId: u, kind: 'journal', sourceId: 'entry:a', date: '2026-02-02', text: 'Po sérii ztrát jsem zvýšil velikost pozice a obchodoval ze vzteku, klasický revenge trading.' });
      await rag.indexDocument({ userId: u, kind: 'journal', sourceId: 'entry:b', date: '2026-02-03', text: 'Trpělivě jsem čekal na pullback k klouzavému průměru a dodržel plán.' });
      await rag.indexDocument({ userId: u, kind: 'report', sourceId: 'report:w5', date: '2026-02-08', text: 'Týdenní report: nejlepší hodiny 09:00 až 10:00, nejslabší setup Reversal, disciplína 82.' });
      await rag.indexDocument({ userId: u, kind: 'psychology', sourceId: 'profile', date: '2026-02-08', text: 'Psychologický profil: impulzivita roste, tolerance rizika vysoká.' });
      await rag.indexDocument({ userId: u, kind: 'market_context', sourceId: 'event:cpi', date: '2026-02-10', text: 'Ekonomická událost US CPI inflace, vysoký dopad, USD.' });
      await rag.indexDocument({ userId: u, kind: 'summary', sourceId: 'discipline:2026-02-02', date: '2026-02-02', text: 'Disciplína 2026-02-02: překročen limit tří obchodů, dva revenge obchody.' });
    });

    it('ranks the semantically closest document first', async () => {
      const revenge = await rag.search(userB, 'obchodoval jsem ze vzteku revenge po ztrátách');
      expect(revenge[0].sourceId).toBe('entry:a');
      const patience = await rag.search(userB, 'čekal jsem trpělivě na pullback');
      expect(patience[0].sourceId).toBe('entry:b');
      const inflation = await rag.search(userB, 'inflace CPI');
      expect(inflation[0]).toMatchObject({ kind: 'market_context', sourceId: 'event:cpi' });
      expect(revenge[0].score).toBeGreaterThan(revenge[revenge.length - 1].score - 1e-9);
      expect(revenge[0].score).toBeGreaterThan(0.2);
    });

    it('returns nothing for unrelated queries instead of noise', async () => {
      expect(await rag.search(userB, 'kolik stojí pivo')).toEqual([]);
    });

    it('filters by kind', async () => {
      const hits = await rag.search(userB, 'disciplína profil report inflace', { kinds: ['report', 'psychology'], limit: 10 });
      expect(hits.length).toBeGreaterThan(0);
      expect(new Set(hits.map((h) => h.kind))).toEqual(new Set(['report', 'psychology']));
    });

    it('filters by inclusive date range', async () => {
      const only = await rag.search(userB, 'disciplína revenge pullback report', { fromDate: '2026-02-02', toDate: '2026-02-03', limit: 20, minScore: 0.01 });
      expect(only.length).toBeGreaterThan(0);
      expect(only.every((h) => h.date === '2026-02-02' || h.date === '2026-02-03')).toBe(true);
      const after = await rag.search(userB, 'disciplína revenge pullback report', { fromDate: '2026-02-08', limit: 20, minScore: 0.01 });
      expect(after.every((h) => (h.date as string) >= '2026-02-08')).toBe(true);
      expect(await rag.search(userB, 'revenge', { fromDate: '2027-01-01' })).toEqual([]);
    });

    it('respects the limit and de-duplicates chunks of the same document', async () => {
      await rag.indexDocument({ userId: userB, kind: 'journal', sourceId: 'entry:long', date: '2026-02-04', text: Array.from({ length: 40 }, () => 'Dlouhý zápis o dodržení plánu a klidu při obchodování.').join(' ') });
      const hits = await rag.search(userB, 'dlouhý zápis o dodržení plánu a klidu', { limit: 3 });
      expect(hits.length).toBeLessThanOrEqual(3);
      expect(new Set(hits.map((h) => `${h.kind}:${h.sourceId}`)).size).toBe(hits.length);
    });

    it('never returns another user\'s documents, even for identical text', async () => {
      const same = 'Naprosto stejný text o disciplíně a pullbacku.';
      await rag.indexDocument({ userId: userA, kind: 'journal', sourceId: 'twin', date: '2026-02-05', text: same });
      await rag.indexDocument({ userId: userB, kind: 'journal', sourceId: 'twin', date: '2026-02-05', text: same });
      const a = await rag.search(userA, same, { limit: 20 });
      const b = await rag.search(userB, same, { limit: 20 });
      expect(a.filter((h) => h.sourceId === 'twin')).toHaveLength(1);
      expect(b.filter((h) => h.sourceId === 'twin')).toHaveLength(1);
      expect(await rag.search(randomUUID(), same)).toEqual([]);
      const rawPoints = await store.countForUser(userA);
      expect(rawPoints).toBe((await rag.stats(userA)).points);
    });

    it('deleteAllForUser removes only that user\'s points and ledger rows', async () => {
      const x = (await t.register()).id;
      await rag.indexDocument({ userId: x, kind: 'journal', sourceId: 'x1', date: '2026-02-05', text: 'Zápis uživatele X o plánu.' });
      const before = await store.countForUser(userB);
      await rag.deleteAllForUser(x);
      expect((await rag.stats(x))).toEqual({ documents: 0, points: 0, byKind: {} });
      expect(await store.countForUser(userB)).toBe(before);
    });
  });

  describe('rebuilding from PostgreSQL', () => {
    it('reindexUser restores the index after the vectors were wiped from Qdrant', async () => {
      const u = await t.register();
      await seedHistory(u);
      await u.agent.put('/journal/entries/2026-01-06').send({ postMarketReview: 'Revenge po ztrátě.' }).expect(200);
      await u.agent.post('/reports/generate').send({ type: 'weekly', date: '2026-01-07' }).expect(201);
      await u.agent.post('/psychology/rebuild').expect(201);
      await u.agent.post('/market/events').send({ kind: 'economic', title: 'Rozhodnutí ECB', impact: 'high', eventTime: '2026-01-08T12:15:00Z' }).expect(201);
      const before = await rag.stats(u.id);
      expect(Object.keys(before.byKind).sort()).toEqual(['journal', 'market_context', 'psychology', 'report', 'summary']);

      await store.deleteForUser(u.id);
      await t.db.query('DELETE FROM rag_documents WHERE user_id = $1', [u.id]);
      expect(await rag.search(u.id, 'Revenge po ztrátě', { minScore: 0.01 })).toEqual([]);

      const result = await t.app.get(RagIndexer).reindexUser(u.id);
      expect(result.total).toBe(before.documents);
      expect(Object.keys(result.indexed).sort()).toEqual(['journal', 'market_context', 'psychology', 'report', 'summary']);
      expect((await rag.stats(u.id)).documents).toBe(before.documents);
      const hit = await rag.search(u.id, 'Revenge po ztrátě');
      expect(hit[0].text).toMatch(/Revenge po ztrátě/);
      expect(await rag.search(u.id, 'Rozhodnutí ECB', { kinds: ['market_context'] })).toHaveLength(1);
    });
  });

  describe('embedding safety', () => {
    it('refuses to open a collection created with a different vector size', async () => {
      const config = t.app.get<AppConfig>(APP_CONFIG);
      const other = new QdrantStore(config, new HashingEmbedder(128));
      await expect(other.ensureCollection()).rejects.toThrow(/vector size 256, embedder produces 128/);
    });

    it('uses deterministic, valid UUID point ids that differ per user, kind, source and chunk', () => {
      const id = pointId('u1', 'journal', 's', 0);
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(pointId('u1', 'journal', 's', 0)).toBe(id);
      expect(new Set([id, pointId('u2', 'journal', 's', 0), pointId('u1', 'report', 's', 0), pointId('u1', 'journal', 't', 0), pointId('u1', 'journal', 's', 1)]).size).toBe(5);
    });
  });
});
