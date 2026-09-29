-- 第三次撞到同一个根因：content_items 是按 import_id 分区的快照表，
-- 只该存「这次导入测量到的数字」。但 tags、封面、AI 诊断结果都是
-- 笔记本身（source_item_id）的属性，不随导入变化——错误地存进快照表后，
-- 下次导入生成新的一批行，这些属性就在界面上"消失"了。
-- 这里把三类笔记级属性合并进一张统一表，schema 层面固定这个区分，
-- 同时把上一轮临时建的 content_item_tags 也并进来，避免维护两张笔记级表。

CREATE TABLE IF NOT EXISTS content_item_profiles (
  source_item_id TEXT PRIMARY KEY,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  cover_bucket TEXT, cover_key TEXT, cover_etag TEXT, cover_sha256 TEXT, cover_content_type TEXT,
  agent_status TEXT NOT NULL DEFAULT 'not-analyzed'
    CHECK (agent_status IN ('not-analyzed','queued','completed','failed')),
  agent_analysis JSONB,
  topic_suggestions JSONB NOT NULL DEFAULT '[]'::jsonb,
  agent_error TEXT,
  analyzed_at TIMESTAMPTZ,
  analyzed_import_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS content_item_profiles_cover_key_idx
  ON content_item_profiles(cover_key)
  WHERE cover_key IS NOT NULL;

-- migrate() 每次启动都会重放全部 migration 文件（没有版本记录表），
-- 所以「迁移数据 + 删列/删表」必须用 DO 块加存在性判断包起来，
-- 否则第二次启动时源列/源表已经不在了，直接报错。
DO $$
BEGIN
  -- 1) 把上一轮的 content_item_tags 并进来
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'content_item_tags') THEN
    INSERT INTO content_item_profiles (source_item_id, tags, updated_at)
    SELECT source_item_id, tags, updated_at FROM content_item_tags
    ON CONFLICT (source_item_id) DO UPDATE SET
      tags = EXCLUDED.tags,
      updated_at = GREATEST(content_item_profiles.updated_at, EXCLUDED.updated_at);

    DROP TABLE content_item_tags;
  END IF;

  -- 2) 把 content_items 上残留的封面 / AI 诊断字段并进来。
  --    同一 source_item_id 可能有多行（多次导入），两组字段分别取"有值优先"的那一行：
  --    封面看哪行有 cover_key，诊断结果看哪行 agent_status 不是默认值（且 analyzed_at 更新）。
  --    用 array_agg(... ORDER BY ...)[1] 而不是 DISTINCT ON，
  --    是因为封面和诊断结果可能分别落在不同的行上（比如封面在新导入行、诊断在旧导入行），
  --    DISTINCT ON 只能整行二选一，会丢掉另一行的数据；分列聚合才能两边都保留。
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'content_items' AND column_name = 'agent_status'
  ) THEN
    INSERT INTO content_item_profiles (
      source_item_id, cover_bucket, cover_key, cover_etag, cover_sha256, cover_content_type,
      agent_status, agent_analysis, topic_suggestions, agent_error, analyzed_at, analyzed_import_id, updated_at
    )
    SELECT
      source_item_id,
      (array_agg(cover_bucket ORDER BY (cover_key IS NOT NULL) DESC, updated_at DESC))[1],
      (array_agg(cover_key ORDER BY (cover_key IS NOT NULL) DESC, updated_at DESC))[1],
      (array_agg(cover_etag ORDER BY (cover_key IS NOT NULL) DESC, updated_at DESC))[1],
      (array_agg(cover_sha256 ORDER BY (cover_key IS NOT NULL) DESC, updated_at DESC))[1],
      (array_agg(cover_content_type ORDER BY (cover_key IS NOT NULL) DESC, updated_at DESC))[1],
      (array_agg(agent_status ORDER BY (agent_status <> 'not-analyzed') DESC, analyzed_at DESC NULLS LAST, updated_at DESC))[1],
      (array_agg(agent_analysis ORDER BY (agent_status <> 'not-analyzed') DESC, analyzed_at DESC NULLS LAST, updated_at DESC))[1],
      (array_agg(topic_suggestions ORDER BY (agent_status <> 'not-analyzed') DESC, analyzed_at DESC NULLS LAST, updated_at DESC))[1],
      (array_agg(agent_error ORDER BY (agent_status <> 'not-analyzed') DESC, analyzed_at DESC NULLS LAST, updated_at DESC))[1],
      (array_agg(analyzed_at ORDER BY (agent_status <> 'not-analyzed') DESC, analyzed_at DESC NULLS LAST, updated_at DESC))[1],
      (array_agg(import_id ORDER BY (agent_status <> 'not-analyzed') DESC, analyzed_at DESC NULLS LAST, updated_at DESC))[1],
      MAX(updated_at)
    FROM content_items
    GROUP BY source_item_id
    ON CONFLICT (source_item_id) DO UPDATE SET
      cover_bucket = COALESCE(content_item_profiles.cover_bucket, EXCLUDED.cover_bucket),
      cover_key = COALESCE(content_item_profiles.cover_key, EXCLUDED.cover_key),
      cover_etag = COALESCE(content_item_profiles.cover_etag, EXCLUDED.cover_etag),
      cover_sha256 = COALESCE(content_item_profiles.cover_sha256, EXCLUDED.cover_sha256),
      cover_content_type = COALESCE(content_item_profiles.cover_content_type, EXCLUDED.cover_content_type),
      agent_status = EXCLUDED.agent_status,
      agent_analysis = EXCLUDED.agent_analysis,
      topic_suggestions = EXCLUDED.topic_suggestions,
      agent_error = EXCLUDED.agent_error,
      analyzed_at = EXCLUDED.analyzed_at,
      analyzed_import_id = EXCLUDED.analyzed_import_id,
      updated_at = GREATEST(content_item_profiles.updated_at, EXCLUDED.updated_at);

    DROP INDEX IF EXISTS content_items_cover_key_idx;
    ALTER TABLE content_items
      DROP COLUMN cover_bucket,
      DROP COLUMN cover_key,
      DROP COLUMN cover_etag,
      DROP COLUMN cover_sha256,
      DROP COLUMN cover_content_type,
      DROP COLUMN agent_status,
      DROP COLUMN agent_analysis,
      DROP COLUMN topic_suggestions,
      DROP COLUMN agent_error,
      DROP COLUMN analyzed_at;
  END IF;
END $$;
