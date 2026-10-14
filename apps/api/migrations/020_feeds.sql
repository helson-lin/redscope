-- 选题池：信息源、采集到的原始内容和采集/选题任务日志。
-- feed_items.content_hash 是规范化链接（去掉跟踪参数、www 和末尾斜杠）的 sha256，同一篇内容被多个源收录时只保留一条。
CREATE TABLE IF NOT EXISTS feed_sources (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  weight INTEGER NOT NULL DEFAULT 3,
  enabled BOOLEAN NOT NULL DEFAULT true,
  last_fetched_at TIMESTAMPTZ,
  last_error TEXT,
  last_new_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS feed_sources_kind_target ON feed_sources (kind, target);

-- 删除信息源时保留已采集的内容（source_id 置空），已经变成选题的内容仍可追溯。
CREATE TABLE IF NOT EXISTS feed_items (
  id UUID PRIMARY KEY,
  source_id UUID REFERENCES feed_sources (id) ON DELETE SET NULL,
  source_name TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  content_hash TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  summary TEXT,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'new',
  topic_id UUID,
  published_at TIMESTAMPTZ,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS feed_items_fetched ON feed_items (fetched_at DESC);
CREATE INDEX IF NOT EXISTS feed_items_unsummarized ON feed_items (fetched_at DESC) WHERE summary IS NULL;

CREATE TABLE IF NOT EXISTS feed_runs (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS feed_runs_kind_started ON feed_runs (kind, started_at DESC);

-- 选题池生成的选题带上 AI 评分和依据的原始链接。
ALTER TABLE topics ADD COLUMN IF NOT EXISTS score INTEGER;
ALTER TABLE topics ADD COLUMN IF NOT EXISTS source_links JSONB NOT NULL DEFAULT '[]'::jsonb;
