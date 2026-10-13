-- 账号画像（单例，id 固定为 1）：定位、目标人群、账号目标、内容支柱等，供 AI 诊断与对话助手使用。
-- 内容支柱同时是 AI 打标签的固定标签体系。
CREATE TABLE IF NOT EXISTS account_profile (
  id SMALLINT PRIMARY KEY DEFAULT 1,
  positioning TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT '',
  goal TEXT,
  stage TEXT NOT NULL DEFAULT '',
  content_pillars JSONB NOT NULL DEFAULT '[]'::jsonb,
  persona TEXT NOT NULL DEFAULT '',
  avoid TEXT NOT NULL DEFAULT '',
  benchmark_accounts TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ,
  CONSTRAINT account_profile_singleton CHECK (id = 1)
);

INSERT INTO account_profile (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
