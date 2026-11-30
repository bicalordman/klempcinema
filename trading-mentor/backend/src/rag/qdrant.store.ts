import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { QdrantClient } from '@qdrant/js-client-rest';
import { createHash } from 'crypto';
import { APP_CONFIG, AppConfig } from '../config/config';
import { EMBEDDER, Embedder } from './embedder';

export type RagKind = 'journal' | 'summary' | 'report' | 'psychology' | 'market_context';
export const RAG_KINDS: RagKind[] = ['journal', 'summary', 'report', 'psychology', 'market_context'];

export interface RagPayload {
  userId: string;
  kind: RagKind;
  sourceId: string;
  chunk: number;
  date: string | null;
  dateNum: number | null;
  text: string;
}

export interface StoredPoint {
  id: string;
  vector: number[];
  payload: RagPayload;
}

export interface SearchFilter {
  userId: string;
  kinds?: RagKind[];
  fromDate?: string;
  toDate?: string;
}

export interface ScoredPayload {
  id: string;
  score: number;
  payload: RagPayload;
}

export function pointId(userId: string, kind: string, sourceId: string, chunk: number): string {
  const hex = createHash('sha1').update(`${userId}|${kind}|${sourceId}|${chunk}`).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function dateToNum(date: string | null | undefined): number | null {
  return date ? Number(date.replace(/-/g, '')) : null;
}

@Injectable()
export class QdrantStore implements OnModuleInit {
  private readonly client: QdrantClient;
  readonly collection: string;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
  ) {
    this.client = new QdrantClient({ url: config.qdrantUrl, apiKey: config.qdrantApiKey, checkCompatibility: false });
    this.collection = config.qdrantCollection;
  }

  async onModuleInit(): Promise<void> {
    await this.ensureCollection();
  }

  async ensureCollection(): Promise<void> {
    const { exists } = await this.client.collectionExists(this.collection);
    if (!exists) {
      await this.client.createCollection(this.collection, {
        vectors: { size: this.embedder.dimensions, distance: 'Cosine' },
      });
    } else {
      const info = await this.client.getCollection(this.collection);
      const vectors = info.config.params.vectors as { size?: number } | undefined;
      if (vectors?.size !== this.embedder.dimensions) {
        throw new Error(
          `Qdrant collection ${this.collection} has vector size ${vectors?.size}, embedder produces ${this.embedder.dimensions}`,
        );
      }
    }
    for (const [field, schema] of [['userId', 'keyword'], ['kind', 'keyword'], ['dateNum', 'integer']] as const) {
      await this.client.createPayloadIndex(this.collection, { field_name: field, field_schema: schema, wait: true });
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.client.getCollections();
      return true;
    } catch {
      return false;
    }
  }

  async upsert(points: StoredPoint[]): Promise<void> {
    if (points.length === 0) return;
    await this.client.upsert(this.collection, {
      wait: true,
      points: points.map((p) => ({ id: p.id, vector: p.vector, payload: { ...p.payload } })),
    });
  }

  async deletePoints(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.client.delete(this.collection, { wait: true, points: ids });
  }

  async deleteForUser(userId: string): Promise<void> {
    await this.client.delete(this.collection, {
      wait: true,
      filter: { must: [{ key: 'userId', match: { value: userId } }] },
    });
  }

  async search(vector: number[], filter: SearchFilter, limit: number, minScore: number): Promise<ScoredPayload[]> {
    const must: Record<string, unknown>[] = [{ key: 'userId', match: { value: filter.userId } }];
    if (filter.kinds && filter.kinds.length > 0) must.push({ key: 'kind', match: { any: filter.kinds } });
    const range: { gte?: number; lte?: number } = {};
    if (filter.fromDate) range.gte = dateToNum(filter.fromDate) as number;
    if (filter.toDate) range.lte = dateToNum(filter.toDate) as number;
    if (range.gte !== undefined || range.lte !== undefined) must.push({ key: 'dateNum', range });
    const res = await this.client.query(this.collection, {
      query: vector,
      limit,
      filter: { must } as never,
      with_payload: true,
      score_threshold: minScore,
    });
    return res.points.map((p) => ({ id: String(p.id), score: p.score, payload: p.payload as unknown as RagPayload }));
  }

  async countForUser(userId: string): Promise<number> {
    const res = await this.client.count(this.collection, {
      filter: { must: [{ key: 'userId', match: { value: userId } }] },
      exact: true,
    });
    return res.count;
  }

  async dropCollection(): Promise<void> {
    await this.client.deleteCollection(this.collection);
  }
}
