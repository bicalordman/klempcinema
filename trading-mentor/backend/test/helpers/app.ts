import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.factory';
import { DatabaseService } from '../../src/db/database.service';
import { QdrantStore } from '../../src/rag/qdrant.store';

export interface TestUser {
  id: string;
  email: string;
  agent: ReturnType<typeof request.agent>;
  token: string;
}

export interface TestApp {
  app: INestApplication;
  db: DatabaseService;
  server: ReturnType<INestApplication['getHttpServer']>;
  register(email?: string): Promise<TestUser>;
  anon(): ReturnType<typeof request.agent>;
  close(): Promise<void>;
}

export const PASSWORD = 'correct-horse-battery-staple';
let counter = 0;

export async function createTestApp(customize?: (b: TestingModuleBuilder) => TestingModuleBuilder): Promise<TestApp> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (customize) builder = customize(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ bodyParser: false });
  configureApp(app);
  await app.init();
  const db = app.get(DatabaseService);
  const server = app.getHttpServer();

  return {
    app,
    db,
    server,
    anon: () => request.agent(server),
    async register(email = `user${++counter}-${Date.now()}@example.com`) {
      const agent = request.agent(server);
      const res = await agent.post('/auth/register').send({ email, password: PASSWORD, displayName: 'Test' }).expect(201);
      return { id: res.body.user.id, email, agent, token: res.body.accessToken };
    },
    async close() {
      const store = app.get(QdrantStore);
      await db.query('TRUNCATE users CASCADE');
      await store.dropCollection().catch(() => undefined);
      await app.close();
    },
  };
}

export interface TradeOverrides {
  [key: string]: unknown;
}

/** Closed LONG trade on a fixed past Monday (2026-01-05) in UTC. Prague = UTC+1 in January. */
export function trade(hourUtc: number, minute = 0, o: TradeOverrides = {}): Record<string, unknown> {
  const day = (o.day as string) ?? '2026-01-05';
  const hh = String(hourUtc).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const durationMin = (o.durationMin as number) ?? 10;
  const closeTotal = hourUtc * 60 + minute + durationMin;
  const ch = String(Math.floor(closeTotal / 60)).padStart(2, '0');
  const cm = String(closeTotal % 60).padStart(2, '0');
  const { day: _d, durationMin: _dm, ...rest } = o;
  return {
    instrument: 'EURUSD',
    direction: 'LONG',
    setup: 'Breakout',
    openedAt: `${day}T${hh}:${mm}:00Z`,
    closedAt: `${day}T${ch}:${cm}:00Z`,
    entryPrice: 1.1,
    exitPrice: 1.102,
    size: 10000,
    riskAmount: 100,
    emotionBefore: 'calm',
    confidence: 4,
    followedPlan: true,
    ...rest,
  };
}

export const WIN = { exitPrice: 1.102 };
export const LOSS = { exitPrice: 1.098 };

/**
 * Seeds a deterministic history for a user (all UTC, Prague = UTC+1):
 *  Mon 01-05: 3 winning Breakout trades at 09:xx Prague
 *  Tue 01-06: 3 losing Reversal trades at 15:xx Prague (revenge: re-entries within minutes, bigger size)
 *  Wed 01-07: 4 trades (one over the limit, acknowledged), mixed
 *  Thu 01-08: 2 winners, Fri 01-09: 1 loser outside plan
 */
export async function seedHistory(u: TestUser): Promise<void> {
  const post = (b: Record<string, unknown>) => u.agent.post('/journal/trades').send(b).expect(201);
  for (const [h, m] of [[8, 0], [8, 30], [9, 0]]) await post(trade(h, m, { day: '2026-01-05', exitPrice: 1.103 }));
  await post(trade(14, 0, { day: '2026-01-06', setup: 'Reversal', exitPrice: 1.098, durationMin: 5, emotionBefore: 'anger' }));
  await post(trade(14, 8, { day: '2026-01-06', setup: 'Reversal', exitPrice: 1.098, durationMin: 5, size: 20000, emotionBefore: 'revenge' }));
  await post(trade(14, 16, { day: '2026-01-06', setup: 'Reversal', exitPrice: 1.098, durationMin: 5, size: 30000, emotionBefore: 'frustration' }));
  await post(trade(8, 0, { day: '2026-01-07', exitPrice: 1.101 }));
  await post(trade(10, 0, { day: '2026-01-07', exitPrice: 1.099 }));
  await post(trade(12, 0, { day: '2026-01-07', exitPrice: 1.1015, setup: 'Pullback' }));
  await post(trade(13, 0, { day: '2026-01-07', exitPrice: 1.0985, setup: 'Pullback', acknowledgeOverLimit: true, followedPlan: false }));
  await post(trade(8, 0, { day: '2026-01-08', exitPrice: 1.102 }));
  await post(trade(9, 30, { day: '2026-01-08', exitPrice: 1.1025 }));
  await post(trade(10, 0, { day: '2026-01-09', exitPrice: 1.098, followedPlan: false, riskAmount: undefined }));
}
