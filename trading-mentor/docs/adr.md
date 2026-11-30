# Architecture Decision Records

Format: Context → Decision → Consequences. Status of all records: Accepted.

## ADR-001 — Modular monolith (NestJS) instead of microservices
**Context.** One developer, one deployable, strong cross-module data needs (reports need metrics + discipline +
psychology + patterns).
**Decision.** A single NestJS application with feature modules; engines are pure functions in their modules.
**Consequences.** Simple deployment and transactions; module boundaries are enforced by convention (controllers →
services → engines/repositories), not by the network. Extraction into services is possible later because agents
already communicate through service interfaces.

## ADR-002 — Raw SQL with `pg` and SQL migration files, no ORM
**Context.** The schema is analytics-heavy (generated columns, jsonb, window logic) and must be verified by actually
running migrations.
**Decision.** Plain `.up.sql` / `.down.sql` files applied by an in-repo runner (checksum, transaction per migration,
advisory lock). Queries are written as parameterised SQL in services.
**Consequences.** Full control and no ORM magic; more boilerplate; every query must remember the `user_id` filter
(covered by tenant-isolation tests).

## ADR-003 — Pure domain engines
**Context.** Discipline, psychology, pattern, analysis and report logic must be testable without a database.
**Decision.** Engines take plain data and return plain data; services load data and persist results.
**Consequences.** Fast, deterministic unit tests; time and timezone are explicit parameters.

## ADR-004 — Discipline limit is a hard cap of 3, enforced with 409 and an explicit acknowledgement path
**Context.** Requirement: max 3 trades per day and the message `Dnešní limit dosažen.`. A real trade that already
happened must not be lost from the journal, otherwise statistics become dishonest.
**Decision.** The 4th+ trade creation returns HTTP 409 with the exact message. The client may repeat the request with
`acknowledgeOverLimit: true`; the trade is stored and a `LIMIT_EXCEEDED` discipline event is recorded. Users may set a
stricter limit (1–3) but never a looser one (DB `CHECK` + validation).
**Consequences.** The UI can block the form and still let the trader log reality; overtrading is tracked.

## ADR-005 — Revenge trading is a rule-based heuristic
**Context.** Revenge trading cannot be observed directly.
**Decision.** Flag a trade opened ≤ 15 minutes after a losing trade closed when size is not reduced or the
pre-trade emotion is negative/impulsive. Thresholds are constants in the engine and documented.
**Consequences.** Transparent and explainable; may produce false positives/negatives. Not a clinical assessment.

## ADR-006 — Psychology profile as EMA fold over daily snapshots
**Context.** Need a long-term profile that is stable but responsive and recomputable.
**Decision.** Store one snapshot per trading day; profile = EMA (α = 0.2) folded over snapshots in date order.
**Consequences.** Idempotent recomputation; α is a documented tuning constant; new users have low-confidence profiles
(`snapshotsCount` is exposed).

## ADR-007 — Qdrant single collection with payload filtering
**Context.** Need RAG over several document kinds per user.
**Decision.** One collection, cosine, 256 dims; payload indexes `userId` and `kind`; mandatory `userId` filter in
every search; deterministic point ids; `rag_documents` ledger in PostgreSQL for hash-based skip and deletion.
**Consequences.** Simple operations and strict tenant isolation; re-embedding requires `POST /rag/reindex`.

## ADR-008 — Local deterministic hashing embedder; no external embedding API
**Context.** The MVP must run offline, without third-party keys, and without a mock.
**Decision.** Implement feature-hashing embeddings (accent-folded unigrams + bigrams + char tri-grams, signed hash,
sublinear TF, L2 norm) behind an `Embedder` interface.
**Consequences.** Real and reproducible retrieval based on lexical/sub-word overlap (works well for Czech
inflections via character n-grams) but **no neural semantic understanding**. Neural embeddings are NOT IMPLEMENTED.

## ADR-009 — Template-based, guard-protected mentor chat; no LLM
**Context.** The chat must use only historical data, RAG, reports and psychology, and must never output BUY, SELL,
ENTRY, EXIT or trade recommendations. A free-running LLM cannot be guaranteed to obey that.
**Decision.** Compose answers deterministically from retrieved context; run `ChatGuard` on the user input (refuse
requests for calls) and on every output (token + pattern check, snippet sanitising, safe fallback). Store the guard
verdict with each message.
**Consequences.** The safety property is testable and holds by construction; answers are less fluent than an LLM's.
The guard is LLM-ready: any future generator must pass `checkOutput`.

## ADR-010 — Agents as small classes with declared contracts
**Context.** Seven agents must document responsibility, inputs and outputs and be testable.
**Decision.** `Agent<I,O>` interface with metadata; `AgentsService` runs them and logs to `agent_runs`.
**Consequences.** Uniform audit trail and listing endpoint; agents are deterministic orchestrations, not autonomous
LLM loops.

## ADR-011 — Plugins: interface first, one real implementation where feasible, otherwise NOT IMPLEMENTED
**Context.** Seven integration points are required, but third-party credentials and live services are unavailable.
**Decision.** Define all seven interfaces. Provide real implementations that can be verified locally (manual calendar,
RSS, TradingView webhook, CSV import, Telegram/Discord with injected `fetch`). OCR has no implementation and says so.
**Consequences.** Nothing is faked; unverified live integrations are listed as such in the self-audit.

## ADR-012 — Cookie-based session via same-origin proxy
**Context.** Storing JWTs in `localStorage` exposes them to XSS.
**Decision.** Backend sets an httpOnly, SameSite=Lax cookie; Next.js rewrites `/api/*` to the backend so the browser
only talks to one origin. Bearer tokens remain supported for non-browser clients.
**Consequences.** No token access from JavaScript; no CORS needed in the default setup; CSRF mitigated by SameSite=Lax
and JSON-only mutation endpoints.

## ADR-013 — Fail-fast configuration, no secrets in the repository
**Context.** Hardcoded secrets are a primary risk.
**Decision.** `JWT_SECRET` (≥ 32 chars) and `DATABASE_URL` are mandatory; there are no defaults. `.env.example`
contains empty values. Tests generate random secrets at runtime.
**Consequences.** Slightly more setup work; no accidental production use of a default secret.

## ADR-014 — Frontend: Next.js App Router with hand-written CSS and SVG charts
**Context.** Few dependencies, small attack surface, Czech UI.
**Decision.** No UI framework and no chart library; reusable `Card`, `Stat`, `LineChart`, `BarChart` components.
**Consequences.** Less polish out of the box, easy to audit and test.
