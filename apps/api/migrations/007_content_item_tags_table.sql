-- tags 是笔记（source_item_id）的属性，不是某次导入快照的属性。
-- content_items 按 import_id 分区，同一篇笔记每次导入都会新增一行，
-- 之前把 tags 存在 content_items 上会导致：(1) 只能看到最新一次导入的标签，
-- (2) 新导入时旧标签被 saveImport() 的默认值 '[]' 直接冲掉。
-- 这里把 tags 迁到独立的、以 source_item_id 为主键的表，彻底跨导入持久化。
--
-- migrate() 每次启动都会重放全部 migration 文件（没有版本记录表），
-- 所以「迁移数据 + 删列」这一步必须用 DO 块加列存在性判断包起来，
-- 否则第二次启动时 content_items.tags 已经被删掉，SELECT 会直接报错。

CREATE TABLE IF NOT EXISTS content_item_tags (
  source_item_id TEXT PRIMARY KEY,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'content_items' AND column_name = 'tags'
  ) THEN
    -- 同一 source_item_id 在不同导入下可能各自打了不同标签，取并集，不丢数据。
    INSERT INTO content_item_tags (source_item_id, tags, updated_at)
    SELECT source_item_id, jsonb_agg(DISTINCT tag ORDER BY tag), MAX(updated_at)
    FROM content_items, jsonb_array_elements_text(tags) AS tag
    GROUP BY source_item_id
    ON CONFLICT (source_item_id) DO UPDATE SET
      tags = (
        SELECT jsonb_agg(DISTINCT t ORDER BY t)
        FROM (
          SELECT jsonb_array_elements_text(content_item_tags.tags) AS t
          UNION
          SELECT jsonb_array_elements_text(EXCLUDED.tags)
        ) merged
      ),
      updated_at = GREATEST(content_item_tags.updated_at, EXCLUDED.updated_at);

    ALTER TABLE content_items DROP COLUMN tags;
  END IF;
END $$;
