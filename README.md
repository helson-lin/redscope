# RedScope

小红书数据导入与分析平台。前端读取创作者中心导出的 XLSX、XLS 或 CSV，支持账号趋势和笔记列表明细，预览并标准化指标；Hono API 将原文件归档到 S3 兼容对象存储，并把导入记录、账号指标、每日趋势和内容表现持久化到 PostgreSQL。

## 项目结构

```text
.
├── app/                    Next.js 页面
├── lib/                    浏览器解析与 API 客户端
├── apps/api/               Hono + PostgreSQL API
├── packages/contracts/     前后端共享的 Zod 数据契约
├── Dockerfile.web
└── docker-compose.yml
```

## 本地开发

先启动 PostgreSQL 和本地 S3 测试存储：

```bash
docker compose up -d postgres minio minio-init
```

再分别运行 Web 和 API，或一次启动两者：

```bash
pnpm install
pnpm dev:all
```

Web 默认运行在 `http://localhost:3000`，API 默认运行在 `http://localhost:8787`。MinIO API 位于 `http://localhost:9000`，管理控制台位于 `http://localhost:9001`（本地账号 `redscope`，密码 `redscope-local-secret`）。

## 登录

进入工作台前需要登录。默认凭据可通过环境变量配置（API 侧）：

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `APP_ACCESS_USERNAME` | 登录账号 | `admin` |
| `APP_ACCESS_PASSWORD` | 登录密码 | `redscope` |
| `APP_ACCESS_NAME` | 右上角头像展示的名称 | `管理员` |
| `APP_SESSION_SECRET` | 会话签名的密钥，生产环境务必配置随机值 | 开发用固定值 |
| `APP_COOKIE_SECURE` | 会话 Cookie 是否加 `Secure` 标记，HTTPS 部署设 `true` | `false` |

登录后浏览器通过 httpOnly Cookie 保持会话（默认 7 天），右上角头像可退出登录。

## Docker

```bash
docker compose up --build
```

PostgreSQL 和 MinIO 分别使用具名卷 `redscope_postgres`、`redscope_minio` 保存数据，容器重启不会丢失导入记录或原始文件。

AI 助手可读取对话中明确给出的公开网页链接。API 通过独立的 `web-sandbox` 容器运行受限的 curl 抓取；该容器不接收 AI 密钥或数据库凭据，也不对宿主机开放端口。网页工具只允许 HTTP/HTTPS 标准端口和公网域名；最多跟随 3 次跳转，每一跳重新校验目标域名和 IP；单页上限 2.5 MB，总抓取时间上限 12 秒。AI 不具备任意命令执行能力。使用 `docker compose up --build` 启动完整服务后，此功能自动可用。

## 小红书自动同步

API 每小时（整点后 0–5 分钟内）通过 `xhs-worker` 用扫码登录的会话导出报表，在服务端解析后入库。解析结果与同来源最近一次导入完全一致时跳过，不产生新的导入记录。

- 登录会话（Playwright storageState）用 AES-256-GCM 加密后存入 `xhs_connection`，密钥只配置在 API：

  ```bash
  echo "XHS_SESSION_KEY=$(openssl rand -base64 32)" >> .env
  ```

- 未配置 `XHS_WORKER_URL` 或 `XHS_SESSION_KEY` 时自动同步关闭，手动导入不受影响。
- 登录失效时状态变为 `needs_login`；遇到验证码或风控提示时变为 `needs_attention` 并停止同步，需要人工处理。
- 更换 `XHS_SESSION_KEY` 会导致已保存的会话无法解密，需要重新扫码。

## Cloudflare R2

生产环境将以下变量替换为 R2 配置，无需改代码：

```dotenv
S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
S3_REGION=auto
S3_ACCESS_KEY_ID=<R2_ACCESS_KEY_ID>
S3_SECRET_ACCESS_KEY=<R2_SECRET_ACCESS_KEY>
S3_BUCKET=redscope-imports
S3_FORCE_PATH_STYLE=false
```

R2 API Token 建议仅授予目标 bucket 的 Object Read & Write 权限。凭据只配置在 API 服务端，不会发送到浏览器。

## 数据边界

- 原始文件先在浏览器解析预览，用户确认后上传到私有对象存储。
- 后端保存文件 SHA-256、对象键，以及标准化指标、趋势、工作表行数据和导入元数据。
- 当前支持小红书「近 30 日观看数据」七工作表结构，以及「笔记列表明细表」内容数据。
- 内容明细保留标题、首次发布时间、体裁、曝光、观看、封面点击率、互动、涨粉、人均观看时长和弹幕。
