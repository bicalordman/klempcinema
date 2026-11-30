# Self-audit

Date: 2026-11-30 (Europe/Prague). Scope: everything under `trading-mentor/`. The numbers below come from runs of the
commands listed in each section on the final code; nothing here is estimated.

## 1. Verification evidence

| Check | Command | Result |
|-------|---------|--------|
| Backend build | `cd backend && npm run build` | passes, no TypeScript errors |
| Backend tests | `TEST_DATABASE_URL=... npm test` | 23 suites, **283 tests passed** (unit 147, integration 13, API 79, agents 29, RAG 15) |
| Migrations | `npm run migrate` and `integration/migrations.spec.ts` | up, down and re-up verified against real PostgreSQL 16 |
| Frontend typecheck | `cd frontend && npm run typecheck` | passes |
| Frontend build | `npx next build` | passes; 9 app routes plus login/register |
| Frontend tests | `npm test` | 7 files, **31 tests passed** |
| End-to-end | `npm run test:e2e` (Playwright, Chrome, real Next.js + NestJS + PostgreSQL + Qdrant) | **19 of 19 steps passed**; video: `/opt/cursor/artifacts/trading-mentor-e2e-passing.webm` |
| Dependency audit | `npm run audit:security` in backend and frontend | 0 vulnerabilities (after pinning `undici` and `postcss` through npm `overrides`) |
| Placeholder scan | search for TODO, FIXME, mock, lorem in `src`, migrations and docs | none in application code; `mock` appears only in frontend test files (see PARTIAL) |

Backend tests use real PostgreSQL and a real Qdrant (a random collection per test file). The only substitutes are a local
HTTP server standing in for an RSS feed and for the Discord/Telegram endpoints.

The e2e run covers: UI registration, recording trades, the limit banner and the 409 `Dnešní limit dosažen.` flow including the
acknowledged override, editing trades, journal entries, CSV import, discipline, analysis, psychology and pattern pages,
generating daily and weekly reports, the mentor chat (answer from history, refusal of trade advice, no forbidden words,
persistence after reload), settings (stricter limit, TradingView token and webhook, calendar event, system info),
the dashboard and morning briefing, sign out and sign in again, and a final check that no unexpected console error or 404 occurred.

The e2e run found one real defect that no other test caught: the report page crashed because the backend returns journal
highlights as objects and the page rendered them as strings. It is fixed, and `report-view.test.tsx` covers it.

## 2. Phase by phase

| # | Phase | Status | Evidence |
|---|-------|--------|----------|
| 1 | Architecture docs | COMPLETED | `docs/architecture.md`, `docs/adr.md` (updated to the final code) |
| 2 | PostgreSQL schema and migrations | COMPLETED | `backend/migrations/0001_core`, `0002_engines`, `0003_chat_rag_agents`; migration spec runs up/down/up |
| 3 | Backend modules (auth, journal, analysis, discipline, psychology, patterns, reports, chat, rag) | COMPLETED | 79 API tests; module map in architecture.md §3 |
| 4 | Frontend pages | COMPLETED | all nine app pages plus login/register exist and are exercised by the e2e run |
| 5 | Seven agents | COMPLETED | `docs/agents.md` generated from each agent's `meta`; 29 agent tests; every run audited in `agent_runs` |
| 6 | RAG with Qdrant | PARTIAL | journal, summaries, reports, psychology and market context are stored and retrieved (15 RAG tests, plus chat tests). The embedder is lexical hashing, not neural |
| 7 | Mentor chat with guard | PARTIAL | guard (input, output, snippet sanitising; English and Czech) is tested and the e2e run confirms refusal. Answers come from a template composer, not an LLM |
| 8 | Reporting | COMPLETED | daily, weekly and monthly builders, storage, delivery, scheduler; tested at unit, API, agent and e2e level (monthly not covered by e2e) |
| 9 | Pattern discovery | COMPLETED | hours, weekdays, setups, news impact, trade-count impact; unit, API and e2e tests |
| 10 | Discipline engine | COMPLETED | limit 3, exact message, overtrading and revenge trading, concurrency lock; unit, API, UI and e2e tests |
| 11 | Psychology engine | COMPLETED | five scores and a long-term EMA profile; unit, API and e2e tests |
| 12 | Plugin interfaces | PARTIAL | all seven interfaces exist; five have real implementations; OCR is NOT IMPLEMENTED; Telegram and Discord were never run against the live services |
| 13 | Tests | COMPLETED | unit, integration, API, agent and RAG suites, plus frontend and e2e |
| 14 | Security audit | COMPLETED | section 3 |
| 15 | Final audit | COMPLETED | this file |

## 3. Security audit

| Area | Finding | Result |
|------|---------|--------|
| Hardcoded secrets | scan of `src`, migrations, docs, compose and workflow for credentials; config fails fast without `DATABASE_URL` and a 32-character `JWT_SECRET` | none in the app. The CI workflow contains a throwaway Postgres password and JWT secret that exist only inside CI service containers |
| Authentication | global `JwtAuthGuard`; only register, login, health and the TradingView webhook (own token check) are public; security spec enumerates every route (at least 51) and fails if one is open without being declared public | enforced by tests |
| Authorisation | every SQL query filters on `user_id`; Qdrant queries carry a mandatory `userId` filter; cross-user access is tested in the API suite | enforced by tests |
| Credentials | bcrypt cost 12, generic login error, throttling (10 per minute on login/register), httpOnly SameSite=Lax cookie, `Secure` in production | verified |
| Injection | all values are bound parameters; the few dynamic SQL fragments are built from constant column lists | reviewed |
| Unsafe imports | CSV: size and row caps, strict parsing, formula-injection sanitising, dedupe; JSON body limit 1.5 MB; `__proto__` payload test | tested |
| SSRF | outbound HTTP only to env-configured RSS feeds, the Telegram API, and Discord hosts on an allow-list; users cannot supply fetch targets other than the Discord webhook URL, which is host-checked | tested |
| Exposed endpoints | `/health` returns only status and two booleans | accepted |
| Transport headers | helmet on the API; the frontend sets `X-Content-Type-Options` and other security headers; CORS allow-list | verified |
| Dependencies | `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities in both packages | verified |
| Webhook token | TradingView token stored as a hash, shown once | tested |

Risks that remain: no MFA, no password reset, no account lockout beyond rate limiting, no refresh or token revocation
(JWT lifetime is the only control, default 8 hours), and `ALLOW_REGISTRATION` defaults to true so a deployed instance should switch it off after setup.

## 4. COMPLETED, PARTIAL, MISSING

### COMPLETED
Architecture docs, migrations, backend modules, all frontend pages, seven agents with documented contracts, reporting
(daily, weekly, monthly), pattern discovery, discipline engine, psychology engine, security hardening, and the test suites listed in section 1.

### PARTIAL
- **Embeddings:** lexical hashing only. Retrieval works and is tested, but it does not match meaning across different words.
- **Mentor chat:** deterministic template answers from real data; no LLM. The guard is tested and is the part that is complete.
- **Telegram and Discord delivery:** tested against local HTTP servers and injected fetch; never run against the live services.
- **RSS news:** tested against a local HTTP server; no real feed was used.
- **Broker import:** one generic column-mapped CSV format; no broker-specific formats.
- **Economic calendar:** entries are typed in by the user through the API and UI; there is no remote provider.
- **Frontend unit tests** use test doubles for `fetch` and the Next router. The e2e run covers the real integration, but only locally.
- **Trade edit form** cannot clear an optional field once it has a value.
- **Monthly report** is covered by unit, API and agent tests but not by the browser e2e run.
- **CI workflow** (`.github/workflows/trading-mentor.yml`): the first GitHub run passed backend build, backend tests, frontend typecheck, build and tests, and failed only at the e2e step because Playwright's ffmpeg was not installed; a fix was pushed and its result is recorded in the pull request, not here.
- **`docker-compose.yml`** was not run: no Docker daemon was available. Verification used native PostgreSQL 16 and Qdrant 1.20.2.

### MISSING (NOT IMPLEMENTED)
- OCR of screenshots (`OCRPlugin` throws `NotImplementedException`).
- Neural embeddings and LLM-written answers.
- Remote economic-calendar and broker-specific importers; the TradingView data API (only alert webhooks).
- Multi-factor authentication, password reset, e-mail verification.
- Application container images and any production deployment configuration.

## 5. Conclusion

Build, backend tests, frontend tests, API, UI (browser e2e), agents, RAG and reporting all pass on the final code. The
system is an MVP: every item above marked PARTIAL or MISSING is a stated limit, not a hidden one. It should not be described as
complete beyond that list.
