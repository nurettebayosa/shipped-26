-- Share cards: one row per "Share my year". Numbers only, plus project names if the owner chose to show them.
CREATE TABLE cards (
  id          TEXT PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  first_name  TEXT,
  sample      BOOLEAN NOT NULL DEFAULT FALSE,
  stats       JSONB NOT NULL,
  story       JSONB NOT NULL
);

-- Community pulse: one anonymous row per builder (a one-way hash of their Netlify user id), updated on each visit.
CREATE TABLE pulse (
  builder     TEXT PRIMARY KEY,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deploys     INTEGER NOT NULL,
  agent_runs  INTEGER NOT NULL,
  night_share REAL NOT NULL
);
CREATE INDEX pulse_deploys ON pulse (deploys);

-- Story cache: the same numbers get the same words, so the model is asked once.
CREATE TABLE stories (
  key         TEXT PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  model       TEXT NOT NULL,
  story       JSONB NOT NULL
);

-- Spend guard: every model call is logged, so a daily cap protects the free credits.
CREATE TABLE ai_calls (
  id          SERIAL PRIMARY KEY,
  at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  visitor     TEXT NOT NULL,
  model       TEXT NOT NULL,
  ok          BOOLEAN NOT NULL,
  ms          INTEGER NOT NULL
);
CREATE INDEX ai_calls_at ON ai_calls (at);
