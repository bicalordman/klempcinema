# Agents

Seven agents implement the behaviour of the system. Each is a Nest provider with a typed `run(input)` method and a `meta` object
(name, responsibility, inputs, outputs, HTTP routes). The sections below are generated from those `meta` objects, so they match the code.

Every execution goes through `AgentRunner`, which writes one row to `agent_runs` (agent, status, input, output, error, duration).
`GET /api/agents` lists the agents with their metadata and `GET /api/agents/runs` returns the audit log of the current user.
`POST /api/agents/:name/run` runs one agent on demand (the JournalAgent is reached through the journal routes instead).

## Scheduling

`SchedulerService` ticks hourly when `ENABLE_SCHEDULER=true`. For each user, in the user's own time zone:

- 07:00 local: `MorningAgent`
- 22:00 local: `ReportingAgent` daily, plus weekly on Sunday and monthly on the last day of the month, with `notify: true`

Runs are idempotent (reports and briefings are upserts). Without `ENABLE_SCHEDULER` nothing runs on a timer; every agent stays reachable over HTTP.

## Agent reference

## MorningAgent (`morning`)

**Responsibility.** Prepares the pre-session briefing: recap of the last trading day, today's remaining trade budget, today's calendar events, weakest hours/setups and the psychology focus. Stores it and indexes it in RAG.

**Inputs**

- `date`: optional YYYY-MM-DD (default today in the user timezone)

**Outputs**

- `text`: Czech briefing text
- `yesterday`: recap
- `budget`: trade budget
- `upcomingEvents`: events of the day
- `focus`: focus points

**HTTP.** `POST /agents/morning/run`, `GET /agents/morning/latest`

## NewsAgent (`news`)

**Responsibility.** Collects news (NewsPlugin) and the economic calendar (EconomicCalendarPlugin), stores items in market_events, indexes them as market context in RAG and flags trades opened within 30 minutes of a high-impact event.

**Inputs**

- `from`: optional ISO time
- `to`: optional ISO time
- `fetchNews`: optional boolean (default true)

**Outputs**

- `newsFetched`: items returned by the news plugin
- `newsStored`: new items stored (duplicates skipped)
- `calendarEvents`: calendar events in range
- `marketContextIndexed`: events indexed in RAG
- `tradesLinked`: trades whose near_news flag changed

**HTTP.** `POST /agents/news/run`, `POST /integrations/news/refresh`

## JournalAgent (`journal`)

**Responsibility.** Owns writes to the trading journal: validates and enriches trades (trade date in user timezone, PnL, R-multiple, news proximity), enforces the 3-trades-per-day limit (409 "Dnešní limit dosažen."), persists, triggers discipline and psychology re-evaluation, indexes the trade in RAG and imports broker CSV files.

**Inputs**

- `action`: record | update | delete | import | entry
- `trade`: trade fields for record/update
- `acknowledgeOverLimit`: record the trade although the daily limit is reached (creates a LIMIT_EXCEEDED event)
- `content`: CSV text for import
- `entry`: daily journal entry (plan, review, mood, lessons)

**Outputs**

- `trade`: stored trade
- `review`: TradeReview (outcome, R, ordinal in day, observations)
- `discipline`: DayEvaluation of the affected day
- `psychology`: refreshed LongTermProfile
- `import`: batch id and imported/skipped/error counts

**HTTP.** `POST /journal/trades`, `PATCH /journal/trades/:id`, `DELETE /journal/trades/:id`, `POST /journal/import`, `PUT /journal/entries/:date`, `POST /agents/journal/run (not exposed, use the journal routes)`

## DisciplineAgent (`discipline`)

**Responsibility.** Evaluates one trading day against the discipline rules (max 3 trades/day, overtrading, revenge trading, plan violations), persists the daily score and events, flags over-limit trades and indexes a day summary in RAG.

**Inputs**

- `date`: YYYY-MM-DD trading day (user timezone)

**Outputs**

- `evaluation`: DayEvaluation (tradeCount, limitReached, message, findings, score) or null when the day has no trades

**HTTP.** `POST /agents/discipline/run`, `GET /discipline/status`, `POST /discipline/evaluate`

## PsychologyAgent (`psychology`)

**Responsibility.** Computes discipline, patience, impulsivity, consistency and risk-tolerance scores from recent trades, stores the daily snapshot, folds the long-term profile (EMA) and indexes the profile insights in RAG.

**Inputs**

- `date`: optional YYYY-MM-DD snapshot day
- `rebuild`: optional boolean, recompute all snapshots

**Outputs**

- `profile`: LongTermProfile (five scores, riskLabel, trend, insights) or null without trades
- `rebuilt`: boolean

**HTTP.** `POST /agents/psychology/run`, `POST /psychology/rebuild`

## PatternAgent (`pattern`)

**Responsibility.** Discovers best/worst hours, weekdays and setups, the impact of news and of the trade count within a day; persists the insights and indexes a textual summary in RAG.

**Inputs**

- `userId`: taken from the authenticated session

**Outputs**

- `patterns`: DiscoveredPatterns (hours, weekdays, setups, newsImpact, tradeCountImpact)
- `summary`: Czech text summary

**HTTP.** `POST /agents/pattern/run`, `GET /patterns`

## ReportingAgent (`reporting`)

**Responsibility.** Builds the daily, weekly (ISO week) or monthly report from trades, discipline, psychology and patterns, stores it, indexes it in RAG and optionally delivers it to the configured Telegram/Discord channels.

**Inputs**

- `type`: daily | weekly | monthly
- `date`: YYYY-MM-DD inside the period
- `notify`: optional boolean

**Outputs**

- `report`: StoredReport (metrics, content, summary)
- `notified`: list of channels that received the summary

**HTTP.** `POST /agents/reporting/run`, `POST /reports/generate`

## Tests

`backend/test/agents/agents.spec.ts` runs each agent against real PostgreSQL and real Qdrant (a local HTTP server stands in for the RSS feed).
`backend/test/agents/scheduler.spec.ts` covers the 07:00/22:00 logic including time zones and idempotency.
Run them with `npm run test:agents` in `backend/`.
