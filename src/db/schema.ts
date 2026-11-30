/**
 * Schéma complet, idempotent (IF NOT EXISTS partout).
 * ⚠️ Les vecteurs sont en 1024 dimensions = bge-m3.
 */
export const SCHEMA_SQL = `
CREATE EXTENSION IF NOT EXISTS vector;

-- ─── 1. Messages bruts : mémoire COURT TERME + source des résumés ───
CREATE TABLE IF NOT EXISTS messages (
  id          BIGSERIAL PRIMARY KEY,
  guild_id    TEXT NOT NULL,
  channel_id  TEXT NOT NULL,
  message_id  TEXT NOT NULL UNIQUE,
  author_id   TEXT NOT NULL,
  author_name TEXT NOT NULL,
  content     TEXT NOT NULL,
  reply_to    TEXT,
  summarized  BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_channel_time_idx ON messages (channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_guild_time_idx   ON messages (guild_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_author_idx       ON messages (guild_id, author_id);

-- ─── 2. Faits durables par utilisateur : mémoire LONGUE ─────
CREATE TABLE IF NOT EXISTS user_facts (
  id         BIGSERIAL PRIMARY KEY,
  guild_id   TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  fact       TEXT NOT NULL,
  embedding  vector(1024),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (guild_id, user_id, fact)
);
CREATE INDEX IF NOT EXISTS user_facts_embedding_idx
  ON user_facts USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS user_facts_lookup_idx
  ON user_facts (guild_id, user_id);

-- ─── 3. Base de connaissances (RAG doc) : hybride dense + plein-texte ───
CREATE TABLE IF NOT EXISTS knowledge (
  id         BIGSERIAL PRIMARY KEY,
  guild_id   TEXT NOT NULL,
  source     TEXT NOT NULL,
  channel_id TEXT,
  author_ids TEXT[] NOT NULL,
  chunk      TEXT NOT NULL,
  embedding  vector(1024),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  tsv        tsvector GENERATED ALWAYS AS (to_tsvector('french', chunk)) STORED
);
CREATE INDEX IF NOT EXISTS knowledge_embedding_idx ON knowledge USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS knowledge_tsv_idx       ON knowledge USING gin (tsv);
CREATE INDEX IF NOT EXISTS knowledge_guild_idx     ON knowledge (guild_id);

-- ─── 4. Résumés de salons : mémoire longue conversationnelle ───
CREATE TABLE IF NOT EXISTS channel_summaries (
  id         BIGSERIAL PRIMARY KEY,
  guild_id   TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  summary    TEXT NOT NULL,
  author_ids TEXT[] NOT NULL,
  covers_to  TIMESTAMPTZ NOT NULL,
  embedding  vector(1024),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  tsv        tsvector GENERATED ALWAYS AS (to_tsvector('french', summary)) STORED
);
CREATE INDEX IF NOT EXISTS channel_summaries_embedding_idx
  ON channel_summaries USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS channel_summaries_channel_idx
  ON channel_summaries (channel_id, covers_to DESC);
CREATE INDEX IF NOT EXISTS channel_summaries_tsv_idx
  ON channel_summaries USING gin (tsv);

-- ─── 5. Préférences utilisateur (opt-out RGPD) ─────────────
CREATE TABLE IF NOT EXISTS user_settings (
  guild_id   TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  opted_out  BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, user_id)
);

-- ─── 6. Journal d'usage (observabilité du coût) ────────────
CREATE TABLE IF NOT EXISTS llm_usage (
  id                BIGSERIAL PRIMARY KEY,
  guild_id          TEXT,
  channel_id        TEXT,
  user_id           TEXT,
  model             TEXT,
  prompt_tokens     INT,
  completion_tokens INT,
  cache_hit_tokens  INT,
  cache_miss_tokens INT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS llm_usage_time_idx ON llm_usage (created_at DESC);

-- Version non nominative pour invalider une opération en cours après effacement.
CREATE TABLE IF NOT EXISTS memory_revisions (
  guild_id TEXT PRIMARY KEY,
  revision BIGINT NOT NULL
);
ALTER TABLE memory_revisions ADD COLUMN IF NOT EXISTS erased_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS conversation_silences (
  channel_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  guild_id TEXT,
  PRIMARY KEY (channel_id, subject_id)
);
CREATE TABLE IF NOT EXISTS member_profiles (
  scope_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  nickname TEXT CHECK (char_length(nickname) BETWEEN 1 AND 32),
  length TEXT CHECK (length IN ('courte', 'détaillée')),
  tone TEXT CHECK (tone IN ('détendu', 'direct', 'calme')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scope_id, user_id)
);

CREATE TABLE IF NOT EXISTS bot_dialogues (
  channel_id TEXT PRIMARY KEY,
  replies SMALLINT NOT NULL CHECK (replies BETWEEN 0 AND 3),
  last_message_id NUMERIC(20,0) NOT NULL
);
`;
