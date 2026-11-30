# Trading Mentor AI — Architecture

Status: MVP. Everything described here exists in this repository unless it is explicitly labelled **NOT IMPLEMENTED**.
The decisions behind the architecture are in [adr.md](./adr.md). The honest implementation status is in [self-audit.md](./self-audit.md).

## 1. Purpose and non-goals

Trading Mentor AI is a **journal-and-reflection** tool for a discretionary day trader. It records trades, measures
discipline and psychology, discovers behavioural patterns, writes periodic reports and answers questions about the
trader's *own history* in a mentor chat.

Hard product rules:

| Rule | Where enforced |
|------|----------------|
| At most **3 trades per day**; once reached the UI/API shows exactly `Dnešní limit dosažen.` | `DisciplineEngine` (pure) + `JournalService` (409 response) + frontend banner |
| Mentor chat **never** outputs BUY, SELL, ENTRY, EXIT and never gives trade recommendations | `ChatGuard` (input guard + output guard), applied to every reply before it is stored or returned |
| Mentor chat uses **only** historical data, RAG, reports and the psychology profile | `ChatService` context builder has no other data source; no external LLM is called |
| No mock / placeholder implementations | Anything not built is labelled NOT IMPLEMENTED (see §12) |

Non-goals: signal generation, trade recommendations, order execution, price prediction.

## 2. System context

```
 Browser (Next.js 15, React 19)
    │  same-origin /api/*  (Next rewrite)
    ▼
 NestJS 11 API  ──── PostgreSQL 16  (system of record, SQL migrations)
    │
    └──────────────── Qdrant 1.x     (vector memory: journal, summaries, reports,
                                       psychology insights, market context)
 Outbound (optional, env-configured): RSS feeds, Telegram Bot API, Discord webhooks
```

* **Frontend** (`frontend/`): Next.js App Router, TypeScript, hand-written CSS, inline-SVG charts. No client-side
  secrets. The browser talks only to its own origin; `next.config.mjs` rewrites `/api/*` to the backend.
* **Backend** (`backend/`): NestJS modular monolith. Raw SQL through `pg` (no ORM) so migrations and queries are
  explicit and reviewable.
* **PostgreSQL**: all business data. Schema owned by `backend/migrations/*.up.sql|down.sql`, applied by a small
  migration runner (`src/db/migrate.ts`).
* **Qdrant**: one collection (default `tm_memory`), cosine distance, 256-dim vectors, payload indexes on
  `userId` and `kind`. Every query carries a mandatory `userId` filter (tenant isolation).

## 3. Backend module map

```
src/
  main.ts / app.module.ts        bootstrap (helmet, cookie-parser, ValidationPipe, CORS allow-list, throttler)
  config/                        env parsing + fail-fast validation (no default secrets)
  db/                            pg pool provider, migration runner + CLI
  common/                        guards (JwtAuthGuard), decorators (@Public, @CurrentUser), time/tz helpers, math helpers
  auth/                          register, login, logout, me, JWT in httpOnly cookie or Bearer header
  settings/                      per-user settings (timezone, balance, notification targets, webhook token)
  market/                        market events (manual economic calendar, news, TradingView alerts) endpoints
  journal/                       trades CRUD, daily journal entries, CSV import
  analysis/                      performance metrics (pure functions) + HTTP endpoints
  discipline/                    DisciplineEngine (pure) + persistence + endpoints
  psychology/                    PsychologyEngine (pure) + long-term profile + endpoints
  patterns/                      PatternEngine (pure) + persistence + endpoints
  reports/                       report builders (daily/weekly/monthly) + persistence + endpoints
  rag/                           Embedder, QdrantStore, RagService (index / search / reindex)
  chat/                          ChatGuard, ChatService (context builder + composer), sessions
  agents/                        7 agents + AgentsService (run + audit log) + endpoints
  plugins/                       7 plugin interfaces, implementations, registry, integration endpoints
  scheduler/                     optional cron that runs agents (ENABLE_SCHEDULER=true)
  health/                        liveness/readiness (DB + Qdrant)
```

Dependency direction: `controllers → services → engines (pure) / repositories (SQL)`. Engines have no I/O so they
are unit-testable with plain data. Agents orchestrate services; they are the only place where several engines and the
RAG index are combined.

## 4. Data model (PostgreSQL)

Defined in `backend/migrations/0001_core.up.sql` … `0003_chat_rag_agents.up.sql` (`0002_engines` holds the discipline, psychology, pattern and report tables). Summary:

| Table | Purpose |
|-------|---------|
| `users` | account, bcrypt hash, unique lower(email) |
| `user_settings` | timezone, account balance, `max_trades_per_day` (1..3), notification targets, TradingView token hash |
| `trades` | journal of trades; generated `trade_date` (user-tz day), `pnl`, `r_multiple`, emotions, plan adherence, news flag, `external_id` for import dedupe |
| `journal_entries` | one per user/day: pre-market plan, post-market review, mood, lessons |
| `market_events` | economic calendar events, news items and TradingView alerts (`kind`, `impact`, `event_time`) |
| `discipline_events` | violations: `LIMIT_EXCEEDED`, `OVERTRADING`, `REVENGE_TRADING`, `PLAN_VIOLATION` |
| `discipline_daily` | one row per user/day: trade count, flags, score |
| `psychology_snapshots` | per-day scores (discipline, patience, impulsivity, consistency, risk tolerance) |
| `psychology_profiles` | long-term profile (EMA fold of snapshots), trend and insights |
| `pattern_insights` | latest discovered patterns per dimension (hour, weekday, setup, news, trade_count) |
| `reports` | generated daily/weekly/monthly reports (metrics + narrative) |
| `chat_sessions`, `chat_messages` | mentor chat history incl. sources used and guard verdict |
| `rag_documents` | ledger of what is indexed in Qdrant (hash, point ids) — enables idempotent upsert, delete, reindex |
| `morning_briefings` | MorningAgent output per day |
| `agent_runs` | audit log of every agent execution (input, output, status, error) |
| `import_batches` | CSV import audit: rows total/imported/skipped/errors |
| `schema_migrations` | applied migrations + checksum |

All user-owned tables carry `user_id` with `ON DELETE CASCADE`; every repository query filters by `user_id`.

## 5. Domain engines (pure TypeScript, no I/O)

### 5.1 Analysis (`analysis/metrics.ts`)
Closed trades only. Computes trade count, win rate, net PnL, gross profit/loss, profit factor, average win/loss,
expectancy, average R, max drawdown (on the cumulative PnL curve), equity curve, breakdown by instrument/setup.

### 5.2 Discipline engine (`discipline/discipline.engine.ts`)
* `MAX_TRADES_PER_DAY = 3` (user setting may only lower it). `evaluateDay(trades, limit)` returns `tradeCount`,
  `limitReached`, `remaining`, `message` (`"Dnešní limit dosažen."` when `tradeCount >= limit`).
* **Overtrading**: any trade whose per-day ordinal exceeds the limit → `LIMIT_EXCEEDED` event; a day with more trades
  than the limit is an overtrading day.
* **Revenge trading**: a trade opened within 15 minutes after a *losing* trade closed **and** (position size ≥ the
  losing trade's size **or** pre-trade emotion ∈ {anger, frustration, revenge, fomo}).
* **Plan violation**: trade recorded with `followedPlan = false`.
* Daily discipline score 0–100 = 100 − penalties (limit exceeded 30 each, revenge 20 each, plan violation 15 each),
  floored at 0.
* Journal API: creating a trade when the limit is already reached returns **409** `{ code: "DAILY_LIMIT_REACHED",
  message: "Dnešní limit dosažen." }`. Because a trade that really happened must still be recordable, the client may
  resend with `acknowledgeOverLimit: true`; it is stored and a `LIMIT_EXCEEDED` event is raised.

### 5.3 Psychology engine (`psychology/psychology.engine.ts`)
Five scores in 0..100 per snapshot window (one trading day, using trailing 20 trades for context):

| Score | Derived from | Direction |
|-------|--------------|-----------|
| discipline | plan adherence, limit compliance, absence of revenge trades | higher = better |
| patience | gap between trades, no quick re-entry after a loss, trades/day vs limit | higher = better |
| impulsivity | quick re-entries, low-confidence trades, impulsive emotions (fomo, impatience, boredom), trades without planned risk | higher = more impulsive |
| consistency | low variation of size and risk per trade, regular trading hours, steady trades/day | higher = better |
| riskTolerance | average planned risk as % of account balance, size escalation after losses | 0 cautious … 100 aggressive; label conservative/moderate/aggressive |

**Long-term profile**: snapshots are stored per trading day; the profile is the exponentially weighted moving
average (α = 0.2) folded over all snapshots in date order, plus trend (last 5 snapshots vs. previous 5) and
text insights. Folding from stored snapshots makes recomputation idempotent.

### 5.4 Pattern engine (`patterns/pattern.engine.ts`)
Groups closed trades and ranks buckets by net PnL / expectancy with a minimum sample size (3):
best/worst **hours** (user timezone), **weekdays**, **setups**; **news impact** (trades within ±30 minutes of a
high-impact event vs others); **trade-count impact** (performance of 1st, 2nd, 3rd, 4th+ trade of the day).
Output carries `sampleSize` and `confidence` (`low` < 10 trades in bucket, `medium` < 30, `high`).

### 5.5 Reporting (`reports/report.builder.ts`)
Daily, weekly (ISO week, Mon–Sun) and monthly reports: metrics, discipline summary, psychology snapshot, top patterns,
and a Czech narrative built from templates over those numbers. Stored in `reports` (unique per user/type/start) and
indexed in Qdrant.

## 6. RAG with Qdrant

```
 source (trade, journal entry, report, psychology insight, market event, daily summary)
   → text builder (Czech text)
   → chunker (≤ 900 chars, sentence aware)
   → Embedder (HashingEmbedder, 256-d, L2-normalised)
   → QdrantStore.upsert (deterministic point id = uuid-from-sha1(user|kind|source|chunk))
   → rag_documents ledger row (content hash → skip unchanged)

 query → Embedder → QdrantStore.search(filter: userId [+ kind, date range]) → ranked hits with score + source
```

Kinds: `journal`, `summary`, `report`, `psychology`, `market_context`.

Embedding honesty: `HashingEmbedder` is a real, deterministic **lexical feature-hashing** embedder (accent-folded
unigrams, bigrams and character tri-grams with signed hashing). It retrieves by lexical/sub-word similarity, not by
neural semantic similarity. A neural embedding provider is **NOT IMPLEMENTED**; the `Embedder` interface exists so it
can be added without touching RAG callers.

## 7. Mentor chat

```
 user message
   → ChatGuard.checkInput  ── asks for a trade call / signal? → fixed refusal (no retrieval, no data)
   → intent detection (performance | discipline | psychology | patterns | report | general)
   → ContextBuilder: trade statistics (SQL), psychology profile, latest report, RAG hits (user-scoped)
   → Composer: deterministic Czech answer assembled from that context (every claim carries a source tag)
   → ChatGuard.checkOutput ── forbidden token / recommendation pattern? → snippet redaction, else safe fallback
   → persisted in chat_messages with sources + guard verdict
```

* The composer is **template-based**; there is no LLM. An LLM-backed composer is **NOT IMPLEMENTED**; if one is added
  later its output must pass `ChatGuard.checkOutput` exactly as the template output does.
* Forbidden output: the words BUY, SELL, ENTRY, EXIT (case-insensitive, whole word, plus Czech equivalents such as
  kup/koupit, prodej/prodat, vstup/vstoupit, výstup/vystoupit) and recommendation patterns ("měl bys…", "doporučuji
  otevřít…", "go long/short", price targets). Quoted journal snippets are sanitised before composition.

## 8. Agents

Each agent implements `Agent<I, O>` (`name`, `responsibility`, `inputs`, `outputs`, `run`). Contract documented in
[agents.md](./agents.md); registry exposed at `GET /agents`, execution at `POST /agents/:name/run`; every run is logged
in `agent_runs`.

| Agent | Responsibility |
|-------|----------------|
| MorningAgent | Pre-session briefing: yesterday recap, today's remaining trade budget, upcoming events, weakest hours/setups, psychology focus |
| NewsAgent | Pulls events/news from plugins, stores in `market_events`, links trades to news proximity, indexes market context |
| JournalAgent | Validates/enriches a trade (R-multiple, trade date, news flag, discipline verdict), persists it, indexes it |
| DisciplineAgent | Evaluates a trading day, persists `discipline_daily` + `discipline_events` |
| PsychologyAgent | Computes the day snapshot, folds the long-term profile, indexes insights |
| PatternAgent | Runs pattern discovery and persists/indexes insights |
| ReportingAgent | Builds, stores, indexes and (optionally) delivers daily/weekly/monthly reports |

## 9. Plugin interfaces

| Interface | Implementation in this repo | Status |
|-----------|-----------------------------|--------|
| `EconomicCalendarPlugin` | `ManualEconomicCalendarPlugin` (events entered through the API, stored in `market_events`) | COMPLETED; remote providers NOT IMPLEMENTED |
| `NewsPlugin` | `RssNewsPlugin` (feeds listed in `NEWS_RSS_FEEDS`, parsed with fast-xml-parser) | COMPLETED (tested against a local HTTP server) |
| `TradingViewPlugin` | `TradingViewWebhookPlugin` (alert webhook authenticated by per-user token, stored as market context) | COMPLETED; TradingView chart/data API NOT IMPLEMENTED |
| `BrokerImportPlugin` | `GenericCsvBrokerImportPlugin` (column-mapped CSV, size/row limits, dedupe, formula-injection sanitising) | COMPLETED; broker-specific formats NOT IMPLEMENTED |
| `OCRPlugin` | interface + `UnavailableOcrPlugin` that throws `NotImplementedException` | **NOT IMPLEMENTED** |
| `TelegramPlugin` | `TelegramBotPlugin` (Bot API `sendMessage`) | COMPLETED against injected fetch; not verified against live Telegram |
| `DiscordPlugin` | `DiscordWebhookPlugin` (host allow-list `discord.com`/`discordapp.com`) | COMPLETED against injected fetch; not verified against live Discord |

## 10. Frontend

Routes (App Router): `/login`, `/register`, `/dashboard`, `/journal`, `/analysis`, `/discipline`, `/psychology`,
`/patterns`, `/reports`, `/chat`, `/settings`. All data comes from the backend through `lib/api.ts`. Authentication is
the httpOnly cookie set by the backend; `AuthGate` redirects to `/login` on 401. Czech UI text.

Pages and the API they use: dashboard (analysis summary, discipline status, psychology profile, morning briefing), journal
(trades, daily entries, CSV import), analysis (metrics, equity curve, breakdowns), discipline (status, evaluations,
events), psychology (profile, snapshots), patterns (discovered patterns, refresh), reports (generate, list, view), chat
(sessions, guarded mentor answers with sources), settings (timezone, daily limit, notification targets, TradingView token,
market events, RAG reindex, system info). Charts are inline SVG; there is no charting dependency.

Frontend verification: vitest component tests (`npm test`) and a Playwright end-to-end run (`npm run test:e2e`) that drives
the real Next.js, NestJS, PostgreSQL and Qdrant stack in Chrome.

## 11. Security architecture

* Global `JwtAuthGuard`; only routes decorated `@Public()` (register, login, health, TradingView webhook which has its
  own token check) are open.
* bcrypt (cost 12), password ≥ 10 characters, login/register throttled, generic error on bad credentials.
* JWT secret must come from `JWT_SECRET` (≥ 32 chars) — the app refuses to start otherwise. No secret is committed.
* JWT in httpOnly, SameSite=Lax cookie (`Secure` in production); Bearer header also accepted for API clients.
* DTO validation with whitelist + forbidNonWhitelisted; request body size limit; helmet; CORS allow-list.
* Every query is scoped by `user_id`; Qdrant queries always filter on `userId`.
* Import hardening: size and row caps, strict parsing, cell sanitising against spreadsheet formula injection, dedupe.
* Outbound HTTP only to env-configured RSS feeds, Telegram API, and Discord hosts (allow-list); users cannot make the
  server fetch arbitrary URLs.
* Audit procedure and findings: see [self-audit.md](./self-audit.md) §Security.

## 12. Explicitly NOT IMPLEMENTED

* Neural/semantic embeddings and LLM-generated mentor answers.
* OCR of screenshots (`OCRPlugin`).
* Remote economic calendar provider and broker-specific import formats.
* Application container images (`docker-compose.yml` starts PostgreSQL and Qdrant only, and was not run because no Docker daemon was available).
* Multi-factor authentication, password reset by e-mail, e-mail verification.
* Live broker connectivity / order execution (non-goal).

## 13. Requirement coverage matrix

| # | Requirement | Section | Code |
|---|-------------|---------|------|
| 1 | Architecture docs | this file, adr.md | `docs/` |
| 2 | PostgreSQL schema + migrations | §4 | `backend/migrations`, `src/db` |
| 3 | Backend: auth, journal, analysis, discipline, psychology, patterns, reports, chat, rag | §3 | `backend/src/*` |
| 4 | Frontend pages | §10 | `frontend/src/app/*` |
| 5 | Seven agents with documented I/O + tests | §8 | `backend/src/agents`, `docs/agents.md` |
| 6 | RAG store/retrieve journal, summaries, reports, psychology, market context | §6 | `backend/src/rag` |
| 7 | Mentor chat guard (no BUY/SELL/ENTRY/EXIT, no recommendations) | §7 | `backend/src/chat` |
| 8 | Daily/weekly/monthly reports | §5.5 | `backend/src/reports` |
| 9 | Pattern discovery (hours, setups, weekdays, news, trade count) | §5.4 | `backend/src/patterns` |
| 10 | Discipline engine (max 3, message, overtrading, revenge) | §5.2 | `backend/src/discipline` |
| 11 | Psychology engine (5 scores, long-term profile) | §5.3 | `backend/src/psychology` |
| 12 | Plugin interfaces (7) | §9 | `backend/src/plugins` |
| 13 | Tests: unit, integration, API, agent, RAG | — | `backend/test`, `frontend` |
| 14 | Security audit | §11 | self-audit.md |
| 15 | Final self-audit | — | self-audit.md |
