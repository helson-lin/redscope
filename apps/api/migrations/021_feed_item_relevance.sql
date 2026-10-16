-- 选题池内容与账号画像的相关度：摘要时由模型打 0-10 分并给出一句理由，低于阈值的内容自动忽略。
-- 未填写账号画像时不打分（保持 NULL）。
ALTER TABLE feed_items ADD COLUMN IF NOT EXISTS relevance INTEGER;
ALTER TABLE feed_items ADD COLUMN IF NOT EXISTS relevance_reason TEXT;
