-- 选题库：AI 诊断/对话给出的选题建议和运营自己的想法，按状态推进到内容生产。
-- title_key 是去掉空白、统一小写后的标题，用于避免重复加入同一个选题（已放弃的选题不参与去重）。
CREATE TABLE IF NOT EXISTS topics (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  title_key TEXT NOT NULL,
  angle TEXT NOT NULL DEFAULT '',
  rationale TEXT NOT NULL DEFAULT '',
  pillar TEXT,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'idea',
  source TEXT NOT NULL DEFAULT 'manual',
  source_item_id TEXT,
  source_item_title TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS topics_active_title_key ON topics (title_key) WHERE status <> 'dropped';
CREATE INDEX IF NOT EXISTS topics_status_updated ON topics (status, updated_at DESC);
