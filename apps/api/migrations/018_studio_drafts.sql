-- 发布追踪：内容工坊导出或复制文案时记录草稿，导入笔记列表后按标题关联到已发布的笔记。
-- 同一篇草稿（id 由前端草稿携带）重复导出只更新内容，不覆盖关联状态。
CREATE TABLE IF NOT EXISTS studio_drafts (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_title TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  own_work BOOLEAN NOT NULL DEFAULT false,
  has_cards BOOLEAN NOT NULL DEFAULT false,
  topic_id UUID,
  status TEXT NOT NULL DEFAULT 'pending',
  link_method TEXT,
  link_score DOUBLE PRECISION,
  source_item_id TEXT,
  -- 用户否决过的建议笔记，之后匹配时不再建议
  rejected_item_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  exported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  linked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 一篇笔记只能关联一篇草稿（待确认的建议也占用该笔记）
CREATE UNIQUE INDEX IF NOT EXISTS studio_drafts_source_item ON studio_drafts (source_item_id) WHERE source_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS studio_drafts_status ON studio_drafts (status, exported_at DESC);

-- 早期版本的建表语句没有这一列；CREATE TABLE IF NOT EXISTS 不会给已存在的表补列，这里单独补上。
ALTER TABLE studio_drafts ADD COLUMN IF NOT EXISTS rejected_item_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
