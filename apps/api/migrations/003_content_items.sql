CREATE TABLE IF NOT EXISTS content_items (
  id BIGSERIAL PRIMARY KEY,
  import_id TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  source_item_id TEXT NOT NULL,
  title TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  content_type TEXT NOT NULL,
  impressions DOUBLE PRECISION NOT NULL,
  views DOUBLE PRECISION NOT NULL,
  cover_click_rate DOUBLE PRECISION NOT NULL,
  likes DOUBLE PRECISION NOT NULL,
  comments DOUBLE PRECISION NOT NULL,
  favorites DOUBLE PRECISION NOT NULL,
  followers_gained DOUBLE PRECISION NOT NULL,
  shares DOUBLE PRECISION NOT NULL,
  average_watch_seconds DOUBLE PRECISION NOT NULL,
  danmaku DOUBLE PRECISION NOT NULL,
  UNIQUE (import_id, position)
);

CREATE INDEX IF NOT EXISTS content_items_import_lookup_idx
  ON content_items(import_id, published_at DESC);
