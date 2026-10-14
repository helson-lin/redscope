-- 草稿箱：studio_drafts 同时保存完整草稿内容，内容工坊编辑时自动保存。
-- exported_at 为空表示草稿还没导出（仍在编辑），只有导出过的草稿参与发布追踪；导出时由应用写入时间。
ALTER TABLE studio_drafts ADD COLUMN IF NOT EXISTS content JSONB;
ALTER TABLE studio_drafts ALTER COLUMN exported_at DROP NOT NULL;
ALTER TABLE studio_drafts ALTER COLUMN exported_at DROP DEFAULT;
CREATE INDEX IF NOT EXISTS studio_drafts_updated ON studio_drafts (updated_at DESC);
