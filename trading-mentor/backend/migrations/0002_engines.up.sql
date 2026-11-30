CREATE TABLE market_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('economic', 'news', 'tradingview')),
  title       text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  impact      text NOT NULL DEFAULT 'low' CHECK (impact IN ('low', 'medium', 'high')),
  event_time  timestamptz NOT NULL,
  currency    text CHECK (currency IS NULL OR length(currency) <= 8),
  source      text NOT NULL,
  external_id text,
  body        text CHECK (body IS NULL OR length(body) <= 4000),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX market_events_user_time_idx ON market_events (user_id, event_time);
CREATE UNIQUE INDEX market_events_external_uq ON market_events (user_id, source, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE discipline_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trade_id   uuid REFERENCES trades(id) ON DELETE CASCADE,
  trade_date date NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('LIMIT_EXCEEDED', 'OVERTRADING', 'REVENGE_TRADING', 'PLAN_VIOLATION')),
  severity   smallint NOT NULL CHECK (severity BETWEEN 1 AND 3),
  details    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX discipline_events_user_date_idx ON discipline_events (user_id, trade_date);
CREATE UNIQUE INDEX discipline_events_trade_kind_uq ON discipline_events (user_id, trade_id, kind) WHERE trade_id IS NOT NULL;
CREATE UNIQUE INDEX discipline_events_day_kind_uq ON discipline_events (user_id, trade_date, kind) WHERE trade_id IS NULL;

CREATE TABLE discipline_daily (
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trade_date       date NOT NULL,
  trade_count      integer NOT NULL CHECK (trade_count >= 0),
  trade_limit      smallint NOT NULL CHECK (trade_limit BETWEEN 1 AND 3),
  limit_reached    boolean NOT NULL,
  overtrading      boolean NOT NULL,
  revenge_count    integer NOT NULL DEFAULT 0,
  plan_violations  integer NOT NULL DEFAULT 0,
  score            integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, trade_date)
);

CREATE TABLE psychology_snapshots (
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  snapshot_date  date NOT NULL,
  discipline     numeric(5,2) NOT NULL CHECK (discipline BETWEEN 0 AND 100),
  patience       numeric(5,2) NOT NULL CHECK (patience BETWEEN 0 AND 100),
  impulsivity    numeric(5,2) NOT NULL CHECK (impulsivity BETWEEN 0 AND 100),
  consistency    numeric(5,2) NOT NULL CHECK (consistency BETWEEN 0 AND 100),
  risk_tolerance numeric(5,2) NOT NULL CHECK (risk_tolerance BETWEEN 0 AND 100),
  sample_size    integer NOT NULL CHECK (sample_size > 0),
  details        jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, snapshot_date)
);

CREATE TABLE psychology_profiles (
  user_id          uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  discipline       numeric(5,2) NOT NULL,
  patience         numeric(5,2) NOT NULL,
  impulsivity      numeric(5,2) NOT NULL,
  consistency      numeric(5,2) NOT NULL,
  risk_tolerance   numeric(5,2) NOT NULL,
  risk_label       text NOT NULL CHECK (risk_label IN ('conservative', 'moderate', 'aggressive')),
  snapshots_count  integer NOT NULL CHECK (snapshots_count > 0),
  trend            jsonb NOT NULL DEFAULT '{}'::jsonb,
  insights         jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pattern_insights (
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dimension    text NOT NULL CHECK (dimension IN ('hour', 'weekday', 'setup', 'news_impact', 'trade_count')),
  data         jsonb NOT NULL,
  sample_size  integer NOT NULL,
  computed_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dimension)
);

CREATE TABLE reports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_type   text NOT NULL CHECK (period_type IN ('daily', 'weekly', 'monthly')),
  period_start  date NOT NULL,
  period_end    date NOT NULL,
  metrics       jsonb NOT NULL,
  content       jsonb NOT NULL,
  summary       text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, period_type, period_start),
  CHECK (period_end >= period_start)
);
CREATE INDEX reports_user_created_idx ON reports (user_id, period_start DESC);
