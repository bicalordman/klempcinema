import { chunkText } from '../../src/rag/chunker';
import { HashingEmbedder, tokenize } from '../../src/rag/embedder';
import { pointId } from '../../src/rag/qdrant.store';

const emb = new HashingEmbedder(256);
const cos = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);

describe('HashingEmbedder', () => {
  it('is deterministic, has the configured dimensions and is L2-normalised', () => {
    const a = emb.embedSync('Revenge obchod po ztrátě');
    const b = emb.embedSync('Revenge obchod po ztrátě');
    expect(a).toEqual(b);
    expect(a).toHaveLength(256);
    expect(Math.sqrt(a.reduce((s, v) => s + v * v, 0))).toBeCloseTo(1, 6);
  });

  it('returns a zero vector for text without tokens', () => {
    expect(emb.embedSync('   ...   ').every((v) => v === 0)).toBe(true);
  });

  it('ignores case and diacritics', () => {
    expect(cos(emb.embedSync('Disciplína'), emb.embedSync('disciplina'))).toBeCloseTo(1, 6);
  });

  it('ranks related texts above unrelated ones', () => {
    const q = emb.embedSync('revenge trading po ztrátě');
    const related = emb.embedSync('Obchod vykazuje znaky revenge tradingu krátce po ztrátě.');
    const unrelated = emb.embedSync('Ekonomická událost: inflace v eurozóně, dopad vysoký.');
    expect(cos(q, related)).toBeGreaterThan(cos(q, unrelated) + 0.15);
  });

  it('matches Czech inflections through character n-grams', () => {
    const q = emb.embedSync('ztráta');
    expect(cos(q, emb.embedSync('velká ztráta'))).toBeGreaterThan(cos(q, emb.embedSync('velký zisk')));
    expect(cos(emb.embedSync('ztrátě'), emb.embedSync('ztráta'))).toBeGreaterThan(0.3);
  });

  it('tokenizes without stop words', () => {
    expect(tokenize('Jak je to s Disciplínou?')).toEqual(['disciplinou']);
  });
});

describe('chunker', () => {
  it('returns no chunks for blank text and one chunk for short text', () => {
    expect(chunkText('   ')).toEqual([]);
    expect(chunkText('Krátká věta. Druhá věta.')).toEqual(['Krátká věta. Druhá věta.']);
  });

  it('splits long text on sentence boundaries under the limit', () => {
    const text = Array.from({ length: 40 }, (_, i) => `Věta číslo ${i} obsahuje nějaký text.`).join(' ');
    const chunks = chunkText(text, 200);
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.every((c) => c.length <= 200)).toBe(true);
    expect(chunks.join(' ')).toBe(text);
  });

  it('hard-splits a single oversized sentence', () => {
    const chunks = chunkText('x'.repeat(2500), 900);
    expect(chunks.map((c) => c.length)).toEqual([900, 900, 700]);
  });
});

describe('pointId', () => {
  it('is deterministic, uuid-shaped and unique per user/kind/source/chunk', () => {
    const id = pointId('u1', 'journal', 'trade:1', 0);
    expect(id).toBe(pointId('u1', 'journal', 'trade:1', 0));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(new Set([id, pointId('u2', 'journal', 'trade:1', 0), pointId('u1', 'report', 'trade:1', 0), pointId('u1', 'journal', 'trade:2', 0), pointId('u1', 'journal', 'trade:1', 1)]).size).toBe(5);
  });
});
