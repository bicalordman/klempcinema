import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { DatabaseService } from '../db/database.service';
import { chunkText } from './chunker';
import { EMBEDDER, Embedder } from './embedder';
import { QdrantStore, RagKind, dateToNum, pointId } from './qdrant.store';

export interface RagDocument {
  userId: string;
  kind: RagKind;
  sourceId: string;
  text: string;
  date?: string | null;
}

export interface RagHit {
  score: number;
  kind: RagKind;
  sourceId: string;
  date: string | null;
  text: string;
}

export interface SearchOptions {
  kinds?: RagKind[];
  limit?: number;
  fromDate?: string;
  toDate?: string;
  minScore?: number;
}

export const DEFAULT_MIN_SCORE = 0.2;

@Injectable()
export class RagService {
  constructor(
    private readonly store: QdrantStore,
    private readonly db: DatabaseService,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
  ) {}

  async indexDocument(doc: RagDocument): Promise<{ status: 'indexed' | 'unchanged' | 'removed'; chunks: number }> {
    const chunks = chunkText(doc.text);
    const hash = createHash('sha256')
      .update(JSON.stringify([doc.text, doc.date ?? null, this.embedder.id]))
      .digest('hex');
    const existing = await this.db.one<{ content_hash: string; point_ids: string[] }>(
      'SELECT content_hash, point_ids FROM rag_documents WHERE user_id = $1 AND kind = $2 AND source_id = $3',
      [doc.userId, doc.kind, doc.sourceId],
    );
    if (chunks.length === 0) {
      if (existing) await this.deleteDocument(doc.userId, doc.kind, doc.sourceId);
      return { status: 'removed', chunks: 0 };
    }
    if (existing?.content_hash === hash) return { status: 'unchanged', chunks: existing.point_ids.length };

    const date = doc.date ?? null;
    const points = await Promise.all(
      chunks.map(async (text, i) => ({
        id: pointId(doc.userId, doc.kind, doc.sourceId, i),
        vector: await this.embedder.embed(text),
        payload: { userId: doc.userId, kind: doc.kind, sourceId: doc.sourceId, chunk: i, date, dateNum: dateToNum(date), text },
      })),
    );
    await this.store.upsert(points);
    const newIds = points.map((p) => p.id);
    const stale = (existing?.point_ids ?? []).filter((id) => !newIds.includes(id));
    await this.store.deletePoints(stale);
    await this.db.query(
      `INSERT INTO rag_documents (user_id, kind, source_id, content_hash, chunk_count, point_ids, indexed_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (user_id, kind, source_id)
       DO UPDATE SET content_hash = EXCLUDED.content_hash, chunk_count = EXCLUDED.chunk_count,
                     point_ids = EXCLUDED.point_ids, indexed_at = now()`,
      [doc.userId, doc.kind, doc.sourceId, hash, newIds.length, newIds],
    );
    return { status: 'indexed', chunks: newIds.length };
  }

  async deleteDocument(userId: string, kind: RagKind, sourceId: string): Promise<void> {
    const existing = await this.db.one<{ point_ids: string[] }>(
      'SELECT point_ids FROM rag_documents WHERE user_id = $1 AND kind = $2 AND source_id = $3',
      [userId, kind, sourceId],
    );
    if (!existing) return;
    await this.store.deletePoints(existing.point_ids);
    await this.db.query('DELETE FROM rag_documents WHERE user_id = $1 AND kind = $2 AND source_id = $3', [
      userId,
      kind,
      sourceId,
    ]);
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.store.deleteForUser(userId);
    await this.db.query('DELETE FROM rag_documents WHERE user_id = $1', [userId]);
  }

  async search(userId: string, query: string, options: SearchOptions = {}): Promise<RagHit[]> {
    const limit = Math.min(Math.max(options.limit ?? 5, 1), 20);
    const vector = await this.embedder.embed(query);
    const raw = await this.store.search(
      vector,
      { userId, kinds: options.kinds, fromDate: options.fromDate, toDate: options.toDate },
      limit * 3,
      options.minScore ?? DEFAULT_MIN_SCORE,
    );
    const seen = new Set<string>();
    const hits: RagHit[] = [];
    for (const r of raw) {
      const key = `${r.payload.kind}:${r.payload.sourceId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({ score: Number(r.score.toFixed(4)), kind: r.payload.kind, sourceId: r.payload.sourceId, date: r.payload.date, text: r.payload.text });
      if (hits.length >= limit) break;
    }
    return hits;
  }

  async stats(userId: string): Promise<{ documents: number; points: number; byKind: Record<string, number> }> {
    const rows = await this.db.query<{ kind: string; n: string }>(
      'SELECT kind, count(*) AS n FROM rag_documents WHERE user_id = $1 GROUP BY kind',
      [userId],
    );
    const byKind: Record<string, number> = {};
    let documents = 0;
    for (const r of rows) {
      byKind[r.kind] = Number(r.n);
      documents += Number(r.n);
    }
    return { documents, points: await this.store.countForUser(userId), byKind };
  }
}
