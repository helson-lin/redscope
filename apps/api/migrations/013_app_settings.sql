-- 单用户应用，设置只有一份（id 固定为 1）：主题色、字号是展示偏好；webhook 用于笔记数据出现
-- 较大波动时推送通知（目前只支持 Bark）。
CREATE TABLE IF NOT EXISTS app_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  theme_color TEXT NOT NULL DEFAULT '#e74b4b',
  font_scale TEXT NOT NULL DEFAULT 'md',
  webhook_enabled BOOLEAN NOT NULL DEFAULT false,
  webhook_type TEXT NOT NULL DEFAULT 'bark',
  webhook_url TEXT,
  fluctuation_threshold_percent INTEGER NOT NULL DEFAULT 50,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT app_settings_singleton CHECK (id = 1)
);

INSERT INTO app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
