-- 设置从「单个主题色」升级为「整套主题」（redscope/notion/codex/vscode/anthropic/comet）。
-- 历史数据统一回填默认主题 redscope；theme_color 列保留但不再使用（应用层已改读写 theme）。
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'redscope';
