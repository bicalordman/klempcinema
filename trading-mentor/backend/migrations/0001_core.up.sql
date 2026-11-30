CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz,
  CONSTRAINT users_email_format CHECK (position('@' in email) > 1 AND length(email) <= 254)
);
CREATE UNIQUE INDEX users_email_lower_uq ON users (lower(email));

CREATE TABLE user_settings (
  user_id                   uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  timezone                  text NOT NULL DEFAULT 'Europe/Prague',
  account_balance           numeric(18,2) NOT NULL DEFAULT 10000 CHECK (account_balance > 0),
  currency                  text NOT NULL DEFAULT 'USD' CHECK (length(currency) = 3),
  max_trades_per_day        smallint NOT NULL DEFAULT 3 CHECK (max_trades_per_day BETWEEN 1 AND 3),
  telegram_chat_id          text,
  discord_webhook_url       text,
  tradingview_token_hash    text,
  notify_reports            boolean NOT NULL DEFAULT false,
  updated_at                timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trades (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  instrument    text NOT NULL CHECK (length(instrument) BETWEEN 1 AND 32),
  direction     text NOT NULL CHECK (direction IN ('LONG', 'SHORT')),
  setup         text CHECK (setup IS NULL OR length(setup) <= 64),
  opened_at     timestamptz NOT NULL,
  closed_at     timestamptz,
  entry_price   numeric(18,6) NOT NULL CHECK (entry_price > 0),
  exit_price    numeric(18,6) CHECK (exit_price IS NULL OR exit_price > 0),
  size          numeric(18,6) NOT NULL CHECK (size > 0),
  fees          numeric(18,2) NOT NULL DEFAULT 0 CHECK (fees >= 0),
  pnl           numeric(18,2),
  risk_amount   numeric(18,2) CHECK (risk_amount IS NULL OR risk_amount > 0),
  r_multiple    numeric(10,3),
  emotion_before text CHECK (emotion_before IS NULL OR length(emotion_before) <= 32),
  emotion_after  text CHECK (emotion_after IS NULL OR length(emotion_after) <= 32),
  confidence    smallint CHECK (confidence IS NULL OR confidence BETWEEN 1 AND 5),
  followed_plan boolean NOT NULL DEFAULT true,
  near_news     boolean NOT NULL DEFAULT false,
  over_limit    boolean NOT NULL DEFAULT false,
  tags          text[] NOT NULL DEFAULT '{}',
  notes         text CHECK (notes IS NULL OR length(notes) <= 4000),
  source        text NOT NULL DEFAULT 'manual',
  external_id   text,
  trade_date    date NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trades_closed_consistent CHECK (
    (closed_at IS NULL AND exit_price IS NULL AND pnl IS NULL)
    OR (closed_at IS NOT NULL AND exit_price IS NOT NULL AND pnl IS NOT NULL AND closed_at >= opened_at)
  )
);
CREATE INDEX trades_user_date_idx ON trades (user_id, trade_date, opened_at);
CREATE INDEX trades_user_opened_idx ON trades (user_id, opened_at DESC);
CREATE UNIQUE INDEX trades_external_uq ON trades (user_id, source, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE journal_entries (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_date          date NOT NULL,
  pre_market_plan     text CHECK (pre_market_plan IS NULL OR length(pre_market_plan) <= 8000),
  post_market_review  text CHECK (post_market_review IS NULL OR length(post_market_review) <= 8000),
  mood                smallint CHECK (mood IS NULL OR mood BETWEEN 1 AND 5),
  lessons             text CHECK (lessons IS NULL OR length(lessons) <= 4000),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, entry_date)
);
