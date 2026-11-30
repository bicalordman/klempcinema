export const EMBEDDER = Symbol('EMBEDDER');

export interface Embedder {
  readonly id: string;
  readonly dimensions: number;
  embed(text: string): Promise<number[]>;
}

const STOP_WORDS = new Set([
  'a', 'i', 'o', 'u', 'k', 's', 'v', 'z', 'na', 'do', 'se', 'si', 'je', 'to', 'ze', 'by', 'jsem', 'jak', 'co',
  'the', 'of', 'and', 'for', 'is', 'in', 'to', 'at', 'on', 'ale', 'tak', 'pro', 'po', 've', 'za', 'od',
]);

export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function tokenize(text: string): string[] {
  return (normalizeText(text).match(/[a-z0-9]+/g) ?? []).filter((t) => !STOP_WORDS.has(t));
}

function fnv1a(input: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic lexical feature-hashing embedder. Features: unigrams, bigrams and character tri-grams
 * (accent-folded). It measures lexical / sub-word similarity, not neural semantic similarity.
 */
export class HashingEmbedder implements Embedder {
  readonly id = 'hashing-v1';

  constructor(readonly dimensions = 256) {}

  async embed(text: string): Promise<number[]> {
    return this.embedSync(text);
  }

  embedSync(text: string): number[] {
    const tokens = tokenize(text);
    const features = new Map<string, { count: number; weight: number }>();
    const add = (feature: string, weight: number) => {
      const cur = features.get(feature);
      if (cur) cur.count += 1;
      else features.set(feature, { count: 1, weight });
    };
    tokens.forEach((tok, i) => {
      add(`u:${tok}`, 1);
      if (i > 0) add(`b:${tokens[i - 1]} ${tok}`, 0.7);
      if (tok.length >= 3) {
        const padded = `^${tok}$`;
        for (let c = 0; c + 3 <= padded.length; c++) add(`c:${padded.slice(c, c + 3)}`, 0.5);
      }
    });
    const vector = new Array<number>(this.dimensions).fill(0);
    for (const [feature, { count, weight }] of features) {
      const idx = fnv1a(feature, 0) % this.dimensions;
      const sign = fnv1a(feature, 0x9e3779b9) & 1 ? 1 : -1;
      vector[idx] += sign * (1 + Math.log(count)) * weight;
    }
    const norm = Math.sqrt(vector.reduce((s, v) => s + v * v, 0));
    return norm === 0 ? vector : vector.map((v) => v / norm);
  }
}
