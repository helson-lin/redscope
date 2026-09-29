CREATE TABLE IF NOT EXISTS imports (
  id TEXT PRIMARY KEY,
  file_name TEXT NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size >= 0),
  source TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL,
  date_start DATE,
  date_end DATE,
  total_rows INTEGER NOT NULL CHECK (total_rows >= 0),
  sheet_count INTEGER NOT NULL CHECK (sheet_count > 0),
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS import_metrics (
  import_id TEXT PRIMARY KEY REFERENCES imports(id) ON DELETE CASCADE,
  impressions DOUBLE PRECISION,
  views DOUBLE PRECISION,
  cover_click_rate DOUBLE PRECISION,
  average_watch_seconds DOUBLE PRECISION,
  total_watch_seconds DOUBLE PRECISION,
  completion_rate DOUBLE PRECISION
);

CREATE TABLE IF NOT EXISTS import_trend_points (
  import_id TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  metric TEXT NOT NULL,
  occurred_on DATE NOT NULL,
  value DOUBLE PRECISION NOT NULL,
  raw_value TEXT NOT NULL,
  PRIMARY KEY (import_id, metric, occurred_on)
);

CREATE TABLE IF NOT EXISTS imported_sheets (
  id BIGSERIAL PRIMARY KEY,
  import_id TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  recognized_as TEXT NOT NULL,
  headers JSONB NOT NULL,
  rows JSONB NOT NULL,
  valid_rows INTEGER NOT NULL,
  issue_rows INTEGER NOT NULL,
  UNIQUE (import_id, position)
);

CREATE INDEX IF NOT EXISTS imports_imported_at_idx ON imports(imported_at DESC);
CREATE INDEX IF NOT EXISTS import_trend_points_lookup_idx ON import_trend_points(import_id, metric, occurred_on);
