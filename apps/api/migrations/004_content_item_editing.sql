ALTER TABLE content_items
  ADD COLUMN IF NOT EXISTS cover_bucket TEXT,
  ADD COLUMN IF NOT EXISTS cover_key TEXT,
  ADD COLUMN IF NOT EXISTS cover_etag TEXT,
  ADD COLUMN IF NOT EXISTS cover_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS cover_content_type TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS agent_status TEXT NOT NULL DEFAULT 'not-analyzed'
    CHECK (agent_status IN ('not-analyzed', 'queued', 'completed', 'failed')),
  ADD COLUMN IF NOT EXISTS agent_analysis JSONB,
  ADD COLUMN IF NOT EXISTS topic_suggestions JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS analyzed_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS content_items_cover_key_idx
  ON content_items(cover_key)
  WHERE cover_key IS NOT NULL;
