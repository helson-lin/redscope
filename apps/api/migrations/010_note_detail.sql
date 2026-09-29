-- 单篇作品数据明细表是快照（同一篇笔记可以隔一周再导一次，数字会变），
-- 所以跟 import_metrics / import_trend_points 一样按 import_id 存；
-- 但明细必须能关联回具体笔记，所以每行都带 source_item_id，
-- 用于跨导入按笔记查询最新一次的过程指标（content-item-editor 的最小读出）。
CREATE TABLE IF NOT EXISTS note_detail_metrics (
  import_id TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  source_item_id TEXT NOT NULL,
  impressions DOUBLE PRECISION,
  views DOUBLE PRECISION,
  cover_click_rate DOUBLE PRECISION,
  average_watch_seconds DOUBLE PRECISION,
  completion_rate DOUBLE PRECISION,
  exit_rate_2s DOUBLE PRECISION,
  followers_gained DOUBLE PRECISION,
  impressions_fan_share DOUBLE PRECISION,
  views_fan_share DOUBLE PRECISION,
  cover_click_rate_fan_share DOUBLE PRECISION,
  average_watch_seconds_fan_share DOUBLE PRECISION,
  completion_rate_fan_share DOUBLE PRECISION,
  exit_rate_2s_fan_share DOUBLE PRECISION,
  PRIMARY KEY (import_id, source_item_id)
);

CREATE INDEX IF NOT EXISTS note_detail_metrics_source_item_id_idx ON note_detail_metrics(source_item_id);

-- 日维度和小时维度的衰减曲线点统一存一张表，用 granularity 区分；
-- occurred_at 是 TIMESTAMPTZ：日维度取当天 00:00 北京时间对应的 UTC 时刻，
-- 小时维度取那一小时整点的北京时间对应的 UTC 时刻，两者可比、可排序。
CREATE TABLE IF NOT EXISTS note_detail_series_points (
  import_id TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  source_item_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  granularity TEXT NOT NULL CHECK (granularity IN ('day', 'hour')),
  occurred_at TIMESTAMPTZ NOT NULL,
  value DOUBLE PRECISION NOT NULL,
  raw_value TEXT NOT NULL,
  PRIMARY KEY (import_id, source_item_id, metric, granularity, occurred_at)
);

CREATE INDEX IF NOT EXISTS note_detail_series_points_lookup_idx
  ON note_detail_series_points(source_item_id, metric, granularity, occurred_at);
