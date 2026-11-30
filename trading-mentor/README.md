# Trading Mentor AI

Journal-and-reflection tool for a discretionary trader: trade journal, discipline engine (max 3 trades per day), psychology
profile, pattern discovery, daily/weekly/monthly reports, Qdrant-backed memory and a guarded mentor chat that only talks about
the user's own history and never gives trade calls.

Stack: NestJS 11 (`backend/`), Next.js 15 (`frontend/`), PostgreSQL 16 (SQL migrations), Qdrant.

- Architecture: [docs/architecture.md](docs/architecture.md), decisions: [docs/adr.md](docs/adr.md)
- Agents: [docs/agents.md](docs/agents.md)
- Honest status (COMPLETED / PARTIAL / MISSING): [docs/self-audit.md](docs/self-audit.md)

## Prerequisites

Node.js 22, PostgreSQL 16, Qdrant (1.20 was used for verification). `docker-compose.yml` starts PostgreSQL and Qdrant:

```bash
export POSTGRES_PASSWORD="$(openssl rand -hex 16)"   # no default password exists
docker compose up -d
```

## Configuration

The backend reads the process environment (no `.env` loader). There are no default secrets: the app refuses to start without
`DATABASE_URL` and a `JWT_SECRET` of at least 32 characters.

| Variable | Required | Meaning |
|----------|----------|---------|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET` | yes | at least 32 characters, e.g. `openssl rand -hex 32` |
| `PORT` | no | backend port, default 4000 |
| `QDRANT_URL`, `QDRANT_API_KEY`, `QDRANT_COLLECTION` | no | default `http://localhost:6333`, none, `tm_memory` |
| `CORS_ORIGINS` | no | comma separated allow-list, default `http://localhost:3000` |
| `ALLOW_REGISTRATION` | no | `true` by default; set `false` after creating your account |
| `ENABLE_SCHEDULER` | no | `true` runs MorningAgent at 07:00 and ReportingAgent at 22:00 per user time zone |
| `NEWS_RSS_FEEDS` | no | comma separated RSS/Atom URLs for the NewsAgent |
| `TELEGRAM_BOT_TOKEN` | no | enables Telegram delivery (chat id is a per-user setting) |
| `NODE_ENV=production` | no | makes the session cookie `Secure` |

Frontend: `BACKEND_URL` (default `http://localhost:4000`) is where Next.js proxies `/api/*`.

## Run

```bash
cd backend
npm ci
export DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/trading_mentor
export JWT_SECRET="$(openssl rand -hex 32)"
npm run migrate        # applies backend/migrations/*.up.sql
npm run build && npm start

cd ../frontend
npm ci
npm run build && npm start      # http://localhost:3000
```

Register an account on `/register`, then use the app. Health check: `GET http://localhost:4000/health`.

## Tests

```bash
cd backend
export TEST_DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/trading_mentor_test   # existing empty database
export TEST_QDRANT_URL=http://localhost:6333
npm test                    # unit, integration, api, agents, rag (real PostgreSQL and Qdrant)
npm run test:unit           # also test:integration, test:api, test:agents, test:rag

cd ../frontend
npm run typecheck && npm test
npm run test:e2e            # Playwright in Chrome against the running stack on :3000/:4000, records a video
```

Security dependency audit: `npm run audit:security` in both packages.

## Safety rules implemented

- At most 3 trades per day. The 4th is rejected with HTTP 409 `Dnešní limit dosažen.` unless the client explicitly acknowledges the violation.
- The mentor chat is guarded on input and output: it never emits BUY, SELL, ENTRY or EXIT and never recommends trades.

## Not implemented

OCR, neural embeddings (retrieval is lexical hashing), LLM-written chat answers, remote economic-calendar providers,
broker-specific import formats, MFA / password reset, application container images. Details in `docs/self-audit.md`.
