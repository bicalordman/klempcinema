CREATE TABLE chat_sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      text NOT NULL DEFAULT 'Nová konverzace',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_sessions_user_idx ON chat_sessions (user_id, created_at DESC);

CREATE TABLE chat_messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('user', 'mentor')),
  content    text NOT NULL,
  sources    jsonb NOT NULL DEFAULT '[]'::jsonb,
  guard      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_session_idx ON chat_messages (session_id, created_at);

CREATE TABLE rag_documents (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('journal', 'summary', 'report', 'psychology', 'market_context')),
  source_id     text NOT NULL,
  content_hash  text NOT NULL,
  chunk_count   integer NOT NULL CHECK (chunk_count >= 0),
  point_ids     text[] NOT NULL DEFAULT '{}',
  indexed_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, source_id)
);

CREATE TABLE morning_briefings (
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  briefing_date date NOT NULL,
  content       jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, briefing_date)
);

CREATE TABLE agent_runs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent       text NOT NULL,
  status      text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  input       jsonb NOT NULL DEFAULT '{}'::jsonb,
  output      jsonb,
  error       text,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX agent_runs_user_idx ON agent_runs (user_id, started_at DESC);

CREATE TABLE import_batches (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plugin         text NOT NULL,
  rows_total     integer NOT NULL,
  rows_imported  integer NOT NULL,
  rows_skipped   integer NOT NULL,
  errors         jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX import_batches_user_idx ON import_batches (user_id, created_at DESC);
