-- 自动同步每小时导出一次，文件字节每次都不同（xlsx 里带生成时间），
-- 所以去重不用 file_sha256，而是对解析后的工作表内容做哈希。
ALTER TABLE imports ADD COLUMN IF NOT EXISTS content_sha256 TEXT;
ALTER TABLE imports ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'manual';

DO $$ BEGIN
  ALTER TABLE imports ADD CONSTRAINT imports_origin_check CHECK (origin IN ('manual', 'xhs-sync'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS imports_source_imported_at_idx ON imports(source, imported_at DESC);

-- 只接一个账号：单行表，id 恒为 1。
-- session_ciphertext 是 Playwright storageState 的 AES-256-GCM 密文，密钥只在 API 环境变量里。
CREATE TABLE IF NOT EXISTS xhs_connection (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  status TEXT NOT NULL CHECK (status IN ('active', 'needs_login', 'needs_attention')),
  nickname TEXT,
  session_ciphertext BYTEA,
  status_reason TEXT,
  connected_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS xhs_sync_runs (
  id BIGSERIAL PRIMARY KEY,
  -- schedule/manual 同步账号与笔记列表；note 是针对单篇笔记的按需导出
  trigger TEXT NOT NULL CHECK (trigger IN ('schedule', 'manual', 'note')),
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
  files JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS xhs_sync_runs_started_at_idx ON xhs_sync_runs(started_at DESC);
