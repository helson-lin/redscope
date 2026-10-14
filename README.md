<p align="center">
  <a href="https://github.com/helson-lin/redscope">
    <img src="apps/web/public/brand/redscope-icon.png" alt="RedScope Logo" width="96" height="96" />
  </a>
</p>

<h1 align="center">RedScope</h1>

<p align="center">小红书数据分析与 AI 内容创作工作台</p>

<p align="center">
  <a href="https://github.com/helson-lin/redscope/stargazers"><img src="https://img.shields.io/github/stars/helson-lin/redscope?style=flat-square&amp;logo=github&amp;label=Stars" alt="GitHub Stars" /></a>
  <a href="https://github.com/helson-lin/redscope/forks"><img src="https://img.shields.io/github/forks/helson-lin/redscope?style=flat-square&amp;logo=github&amp;label=Forks" alt="GitHub Forks" /></a>
  <a href="https://github.com/helson-lin/redscope/issues"><img src="https://img.shields.io/github/issues/helson-lin/redscope?style=flat-square&amp;label=Issues" alt="GitHub Issues" /></a>
  <a href="https://github.com/helson-lin/redscope/commits"><img src="https://img.shields.io/github/last-commit/helson-lin/redscope?style=flat-square&amp;label=Last%20commit" alt="GitHub Last Commit" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&amp;logo=nextdotjs&amp;logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/React-19-149ECA?style=flat-square&amp;logo=react&amp;logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript" />
</p>

RedScope 是小红书创作者的数据导入、分析与内容创作工作台。支持手动导入创作者中心报表、扫码后定时同步、账号趋势与笔记表现分析，以及将单条 X 推文和配图整理成可编辑的小红书图文草稿。

原始报表归档到私有 S3 兼容对象存储，标准化数据保存到 PostgreSQL。无需配置 AI 密钥即可使用报表导入、数据概览和趋势分析。

## 功能

| 模块 | 能力 |
| --- | --- |
| 数据导入 | XLSX、XLS、CSV 预览、工作表识别、异常行提示、确认入库 |
| 数据概览 | 合并同一统计周期的观看、互动、涨粉、发布报表 |
| 趋势分析 | 近 7 / 14 / 30 天指标、趋势图、每日明细与可用周期对比 |
| 笔记分析 | 笔记列表、历史快照、增长表现、标签、封面与 AI 诊断 |
| 自动同步 | 扫码连接创作者中心，每小时同步账号观看报表和笔记列表 |
| AI 助手 | 结合数据对话；配置隔离抓取服务后可读取对话中的公开网页链接 |
| 选题池 | 定时采集 RSS、Reddit、YouTube、Hacker News、GitHub Trending 与 GitHub 新项目，去重并写中文摘要，每天由 AI 评分挑出 3–5 个选题放进选题库 |
| 内容工坊 | 单条 X 推文及原图 → 中文文案 → 编辑与发布校验 → ZIP 发布包 |
| 设置 | 界面外观、数据波动阈值与 Bark 通知 |

## 技术与目录

前端使用 Next.js 16、React 19；API 使用 Hono、PostgreSQL 和 S3 兼容存储；同步服务使用 Playwright Chromium。共享的 Zod 契约与解析器同时用于浏览器和服务端。

```text
.
├── apps/
│   ├── web/                     Next.js：路由、组件、浏览器端逻辑
│   ├── api/                     Hono API、数据库迁移、对象存储与同步调度
│   ├── xhs-worker/              Chromium 登录与报表导出
│   └── web-sandbox/             隔离的公开网页抓取服务
├── packages/
│   ├── contracts/               共享数据类型与 Zod 校验
│   └── parsers/                 共享报表解析器
├── .env.example                 本地配置示例
├── docker-compose.yml           完整服务栈
├── docker-compose.deploy.yml    特定部署环境的替代镜像与 worker 占位服务
└── pnpm-workspace.yaml
```

## 快速开始：Docker

需要 Docker 与 Docker Compose。在项目根目录执行：

```bash
cp .env.example .env
```

编辑 `.env`，填写需要启用的 AI、登录和自动同步配置；手动导入不需要 AI 密钥或小红书登录会话。然后启动完整服务：

```bash
docker compose up -d --build
```

打开 `http://localhost:3000`。开发默认工作台账号为 `admin`，密码为 `redscope`；它与小红书扫码登录是两套独立的登录状态。

| 服务 | 本地地址 | 用途 |
| --- | --- | --- |
| Web | `http://localhost:3000` | 工作台入口 |
| API | `http://localhost:8787/api/health` | 健康检查 |
| PostgreSQL | `localhost:5432` | 标准化报表、设置、加密的小红书会话 |
| MinIO API | `http://localhost:9000` | 私有对象存储 |
| MinIO 控制台 | `http://localhost:9001` | 开发账号 `redscope` / `redscope-local-secret` |
| xhs-worker | 容器网络内 `http://xhs-worker:8789` | Chromium 登录与导出 |
| web-sandbox | 容器网络内 `http://web-sandbox:8788` | 公开网页抓取 |

数据库与文件分别保存在 `redscope_postgres`、`redscope_minio` 具名卷中。重启服务或普通 `docker compose down` 不会删除这些卷；`docker compose down -v` 会删除本地数据。

### 更新与重启

```bash
# 查看服务状态与近期 API 日志
docker compose ps
docker compose logs --tail=100 api

# 修改了 .env 或 Compose 环境变量：重新创建 API
docker compose up -d --no-deps --force-recreate api

# 修改了 API 源码：重新构建镜像并启动
docker compose up -d --build --no-deps api

# 仅重启现有容器，不重新读取 .env 或构建源码
docker compose restart api
```

Compose 从根目录 `.env` 读取变量替换值，但只向容器传入 `environment` 中声明的变量。数据库与 S3 地址在默认 Compose 文件中指向容器内服务；更换这些服务时需要同步修改 Compose 或添加覆盖文件。

## 本地开发

需要 Node.js 24、pnpm 11.19.0、Docker 与 Docker Compose。页面测试使用 Node 的 TSX 加载钩子，ZIP 测试还需要系统提供 `unzip`。

运行与 CI 相同的检查（CI 在 PR 和推送到 master 时自动执行）：

```bash
pnpm typecheck
pnpm test
```

pnpm 需要运行在 Node 24 上：项目通过 `.node-version`、`engines` 和 Volta 声明了版本，但用 Volta 全局安装的 pnpm 会固定使用安装时的 Node 版本。`pnpm exec node -v` 不是 24 时，部分页面测试会因 Node 22 的模块加载钩子问题失败。

```bash
cp .env.example .env
pnpm install --frozen-lockfile
docker compose up -d postgres minio minio-init
```

在项目根目录用 `pnpm dev:all` 同时启动 Web 和 API，或分别在两个终端启动：

```bash
# 终端一：启动 Web（默认 3000）
pnpm dev

# 终端二：启动 API（默认 8787）
pnpm --filter @redscope/api dev
```

API 的 `dev` 脚本会自动加载根目录 `.env`（文件不存在时跳过；当前 shell 中已设置的同名变量优先）。`.env` 只加载到 API 进程，其中的 `PORT=8787` 不会影响 Web 的 3000 端口。本地 MinIO 需要 `.env` 中的 `S3_FORCE_PATH_STYLE=true`。

Web 默认将 `/api/*` 转发到 `http://localhost:8787`。如果 API 地址不同，为 Web 启动进程设置 `API_INTERNAL_URL`；该值也用于 Next.js 构建时生成代理规则。

开发时只运行一套 API。不要同时启动完整 Docker API 和本机 API 占用 `8787`，也不要启动多个本地 API 监听器；之前用 `docker compose up -d` 启动过完整服务时，先执行 `docker compose stop api` 再启动本机 API。

### 本机 API 使用容器中的同步与抓取服务

默认 Compose 不向宿主机开放 worker 和 sandbox 端口。若本机 API 需要调用它们，在项目根目录创建 `docker-compose.local.yml`：

```yaml
services:
  xhs-worker:
    ports:
      - "127.0.0.1:8789:8789"
  web-sandbox:
    ports:
      - "127.0.0.1:8788:8788"
```

启动这两个服务：

```bash
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build xhs-worker web-sandbox
```

在根目录 `.env` 中添加下列配置，并重新启动本机 API：

```dotenv
XHS_WORKER_URL=http://localhost:8789
WEB_SANDBOX_URL=http://localhost:8788
# 填写下文生成的密钥，不要直接使用占位文本
XHS_SESSION_KEY=<32字节随机值的base64编码>
```

以后重建这些服务时继续使用同一个覆盖文件，以保留本机端口映射。

## 配置说明

基础变量可参考 [.env.example](.env.example)。下表中的可选变量未全部列在示例文件中，可按需添加到根目录 `.env`。

### 数据库与对象存储

| 变量 | 用途 |
| --- | --- |
| `DATABASE_URL` | API 的 PostgreSQL 连接字符串 |
| `PORT` | API 监听端口，默认 `8787`；应只传给 API 进程 |
| `API_INTERNAL_URL` | Web 转发 API 请求的地址 |
| `S3_ENDPOINT`、`S3_REGION` | S3 兼容服务地址与区域 |
| `S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY` | 服务端对象存储凭据 |
| `S3_BUCKET` | 已创建的私有存储桶，默认 `redscope-imports` |
| `S3_FORCE_PATH_STYLE` | 本地 MinIO 使用 `true` |

API 启动时执行数据库迁移并检查对象存储桶是否可访问。默认 Compose 的初始化服务负责创建开发存储桶。

### 工作台登录

| 变量 | 说明 | 默认值 |
| --- | --- | --- |
| `APP_ACCESS_USERNAME` | 工作台账号 | `admin` |
| `APP_ACCESS_PASSWORD` | 工作台密码 | `redscope` |
| `APP_ACCESS_NAME` | 用户展示名称 | `管理员` |
| `APP_SESSION_SECRET` | 工作台会话签名密钥 | 开发固定值 |
| `APP_COOKIE_SECURE` | HTTPS 部署时设为 `true` | `false` |

工作台会话使用 HttpOnly Cookie，有效期为 7 天。对外部署前修改默认凭据，设置随机会话签名密钥，并通过 HTTPS 提供服务。`APP_SESSION_SECRET` 与 `XHS_SESSION_KEY` 用途不同，需要分别配置。

### AI 与网页抓取

| 变量 | 用途 |
| --- | --- |
| `DEEPSEEK_API_KEY` | AI 助手、笔记诊断，以及内容工坊的默认模型服务 |
| `DEEPSEEK_VISION_MODEL` | 内容工坊的 DeepSeek 视觉模型，默认 `deepseek-flash` |
| `CONTENT_AI_API_KEY` | 内容工坊改用其他 OpenAI 兼容服务时的密钥 |
| `CONTENT_AI_BASE_URL` | 兼容服务地址，包含服务要求的 `/v1` 路径 |
| `CONTENT_AI_MODEL` | 兼容服务的文字模型 |
| `CONTENT_VISION_MODEL` | 兼容服务的视觉模型 |
| `X_BEARER_TOKEN` | X 公开嵌入数据抓取失败时的 API 回退凭据，可选 |
| `WEB_SANDBOX_URL` | 公开网页抓取服务地址：AI 助手读链接、选题池读 RSS 都经由它 |
| `GITHUB_TOKEN` | 内容工坊读取 GitHub 素材、选题池搜索 GitHub 新项目时使用，提高 API 频率上限，可选 |
| `FEED_COLLECT_INTERVAL_MINUTES` | 选题池定时采集间隔，默认 `60` 分钟，最小 10；设为 `0` 关闭定时采集（仍可手动采集） |
| `FEED_PICK_HOUR` | 选题池每天自动 AI 选题的北京时间小时，默认 `8`；每天只自动选一次，需要配置文本模型 |
| `FEED_MIN_RELEVANCE` | 选题池自动忽略的相关度阈值（0–10），默认 `4`；摘要时与账号画像相关度低于该值的新内容自动忽略，设为 `0` 关闭 |
| `TAVILY_API_KEY`、`BRAVE_SEARCH_API_KEY` | 按选题创作时自动检索资料的网页搜索服务，配置其一即可（都配置时优先 Tavily；Brave 的正文经 `WEB_SANDBOX_URL` 读取）。未配置时按 AI 的通用知识写作，可选 |

`CONTENT_AI_*` 替换内容工坊与选题池的模型服务。使用兼容服务处理纯图片素材时，需要配置视觉模型；未配置时会提示错误。AI 生成与视觉分析消耗模型服务额度，编辑、复制、水印和 ZIP 导出在浏览器本地完成。

## 选题池

「选题池」页面添加信息源后，API 按 `FEED_COLLECT_INTERVAL_MINUTES` 定时采集，也可以点「全部采集」，或在展开的信息源列表里单独采集某一个源（停用的源也可以）。

| 类型 | 填写 | 采集方式 |
| --- | --- | --- |
| RSS | 订阅链接 | 经网页沙箱读取 RSS/Atom |
| Reddit | 子版块名 | 版块当天热门的 RSS |
| YouTube | UC 开头的频道 ID | 频道视频 RSS |
| Hacker News | 最低分数，默认 100 | hnrss.org 首页 RSS |
| GitHub 新项目 | 可选的 `topic:`、`language:` 条件 | 官方搜索接口：最近 7 天新建、星数最多的仓库 |
| GitHub Trending | 可选的语言与周期，如 `typescript weekly` | 读取 github.com/trending 页面（daily / weekly / monthly），默认全部语言当日榜 |

每个信息源每次最多入库 30 条最近 7 天的内容。内容按规范化链接（去掉跟踪参数、`www` 与末尾斜杠）的 SHA-256 去重，同一链接被多个源收录时只保留一条。配置了文本模型时，每次采集后为最多 40 条新内容写中文摘要。填写了账号画像时，摘要同时给出与账号的相关度（0–10）和一句理由；低于 `FEED_MIN_RELEVANCE`（默认 4）的内容自动移到「已忽略」，可以在筛选里查看并恢复。之前没打过相关度的待选内容会在下次采集时补打。

AI 选题读取最近 72 小时的待选内容（按相关度、信息源权重优先），结合账号画像、高表现笔记、已发布草稿表现和最近 14 天的选题，按「信息增量 30% + 相关度 25% + 可执行性 20% + 差异化 15% + 历史表现 10%」给出最多 5 个选题。模型只给各维度打 0–10 分，总分由服务端计算。选题进入选题库时带评分、理由、需核实的风险和原文链接；在内容工坊按选题创作时，原文链接会作为参考来源一起交给资料检索。

每天到 `FEED_PICK_HOUR` 之后的第一次定时采集结束时自动选题一次，也可以随时点「AI 选题」。采集与选题任务串行执行，结果记录在 `feed_runs` 表。

## 数据导入与分析

进入「数据导入」，选择创作者中心导出的 XLSX、XLS 或 CSV，检查工作表预览、识别结果与异常提示，再确认保存。单文件限制为 20 MB。

| 报表 | 识别结构与用途 |
| --- | --- |
| 近 30 日观看数据 | `账号总体观看数据` 与观看相关趋势；曝光、观看、时长、点击率等 |
| 近 30 日互动数据 | `账号总体互动数据` 与点赞、评论、收藏、分享趋势 |
| 近 30 日涨粉数据 | `账号总体涨粉数据` 与净涨粉、关注、取关、主页访客趋势 |
| 近 30 日发布数据 | `账号总体发布数据` 与总发布、视频、图文发布趋势 |
| 笔记列表明细 | 包含 `笔记标题`、`首次发布时间` 等列；用于笔记分析与历史快照 |
| 单篇基础数据明细 | `基础数据总览` 与按天或小时的趋势；手动导入时选择对应笔记 |
| 其他表格 | 保留为通用数据表，可预览与归档，不自动作为账号分析数据 |

账号报表按工作表结构识别，不依赖文件名。同一统计起止日期内，各类最新账号报表的指标与趋势合并展示；同类新报表替换旧快照，不累加重复导入的汇总值；不同日期范围不会混合。仅导入其中一类也可以查看该类可用指标，缺失指标不会补成零。

原始文件、文件 SHA-256、对象位置、导入时间、工作表行数据与标准化指标均保存在服务端。笔记的标签、封面和 AI 诊断结果跨导入共享；指标快照用于观察表现变化。设置页可启用 Bark 通知，笔记列表导入后比较前后两次快照，达到配置阈值时推送。

账号报表用于「数据概览」「趋势分析」；「笔记分析」还需要笔记列表。导入发布报表不会自动生成逐篇笔记列表。

## 小红书自动同步

完整 Docker 服务栈已配置内部 worker 地址；在根目录 `.env` 中添加有效的 `XHS_SESSION_KEY` 后，重新创建 API 容器即可启用扫码入口。

生成密钥：

```bash
openssl rand -base64 32
```

把输出作为 `.env` 中唯一的 `XHS_SESSION_KEY` 值保存。必须是 **32 字节随机值的 base64 编码**，不要把命令本身或占位文本当成密钥。

1. 登录 RedScope，进入「数据导入」，点击「扫码连接」。
2. 使用小红书 App 扫码，并在手机上确认登录。
3. 服务端保存加密会话后立即启动首次同步；后续每小时在整点后 0–5 分钟内执行。
4. 在同步面板查看连接状态、下次执行时间、最近结果，或点击「立即同步」。

定时同步当前导出近 30 日**观看数据**与笔记列表；互动、涨粉、发布报表可手动导入。单篇明细通过针对某篇笔记的同步操作导出，不属于每小时任务。

| 状态 | 含义与操作 |
| --- | --- |
| `disconnected` | 尚未保存小红书会话，需在 RedScope 内扫码连接 |
| `active` | 已连接，可手动或定时同步 |
| `needs_login` | 登录失效，需重新扫码 |
| `needs_attention` | 验证码或风控等需要人工处理，自动同步暂停 |

会话使用 AES-256-GCM 加密后保存到 PostgreSQL，密钥只配置在 API。缺少 worker 地址、缺少密钥或密钥格式无效时自动同步关闭。更换密钥会使旧会话无法解密，需要重新扫码；普通 API 重启不要求更换密钥。

同步内容与同来源最近一次导入完全相同时跳过，不生成重复记录。worker 依赖创作者中心的网页流程，页面改版或平台限制可能影响导出；遇到验证码或风控时需要人工处理。

## 内容工坊：X 推文转小红书图文

进入「内容工坊」（`/studio`），粘贴单条 `https://x.com/<用户名>/status/<ID>` 链接，读取原文和配图，生成中文要点、标题、正文与话题，编辑后导出发布包。

- 优先读取公开嵌入数据，失败时可使用配置的 X API Token 回退。抓取不可用时，可补充正文或最多 4 张 `https://pbs.twimg.com/media/…` 原图链接；纯图片素材可以不填正文。
- 有图时使用视觉模型逐张分析。原图无法获取、视觉请求失败或图片无法辨认时会明确报错，不生成虚构的图片分析。图片经服务端下载和格式检查后传给模型，每张限制 8 MB / 20 秒。
- 保留完整、可编辑的草稿。当前应用的发布校验限制为标题 20 字符、正文 800 字符、最多 5 个话题；超限时提示具体字段并暂时禁用复制与导出。
- 发布参考图可逐张选择，默认添加「来源 X · @原作者」水印；关闭水印时保留原始文件。GIF 添加水印时导出首帧 PNG。
- ZIP 包含所选参考图、`小红书文案.txt`、`草稿.json`、`来源与说明.txt`。草稿保存在当前浏览器 localStorage，不跨设备同步。
- 当前只处理单条推文及配图，不读取完整线程、引用推文、外链文章或视频画面。生成图文草稿，不生成视频或公众号文章。

导出后打开创作者中心，手动上传图片、粘贴文案并确认发布。当前没有自动填充或自动发布功能，小红书扫码会话仅用于报表同步。

## 存储与部署

生产环境可使用已有 PostgreSQL 与 S3 兼容存储。以 Cloudflare R2 为例，在 API 进程中设置：

```dotenv
S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
S3_REGION=auto
S3_ACCESS_KEY_ID=<R2_ACCESS_KEY_ID>
S3_SECRET_ACCESS_KEY=<R2_SECRET_ACCESS_KEY>
S3_BUCKET=redscope-imports
S3_FORCE_PATH_STYLE=false
```

提前创建存储桶，凭据授予所需桶的读写权限。Docker 部署时在 Compose 覆盖文件的 `api.environment` 中配置这些值；仅修改根目录 `.env` 的 S3 变量不会覆盖默认 Compose 写死的 MinIO 配置。

`docker-compose.deploy.yml` 是特定环境的镜像替代方案，并非通用生产配置。它把 xhs-worker 替换为返回 HTTP 503 的占位服务，**不能扫码或自动同步**。需要同步时使用默认 Chromium worker，或提供兼容的真实 worker；不要用占位服务的容器运行状态判断同步是否正常。

公开网页抓取通过独立 `web-sandbox` 服务进行，限制为公网 HTTP/HTTPS 地址，并校验跳转目标；默认最多 3 次跳转、单页 2.5 MB、总超时 12 秒。该服务不接收数据库或对象存储凭据。模型密钥、存储凭据与小红书会话不应写入前端或提交到仓库。

## 开发命令与验证

在项目根目录执行：

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 仅启动 Web |
| `pnpm dev:all` | 同时启动 Web 与 API；继承当前环境，不自动读取根目录 `.env` |
| `pnpm typecheck` | Web、API、worker 类型检查 |
| `pnpm test:account` | 账号报表识别、合并、持久化、日期与页面显示测试 |
| `pnpm test:studio` | 推文读取、文案与视觉生成、发布校验、水印、ZIP 与页面测试 |
| `pnpm build` | 使用 webpack 构建 Web |
| `pnpm build:turbopack` | 使用 Turbopack 构建 Web |
| `pnpm start` | 启动已构建的 Web；不会同时启动 API |

API 启动时运行 `apps/api/migrations/` 中的迁移。前后端共用 `packages/contracts` 和 `packages/parsers`，修改报表结构时同步检查解析、校验、存储和展示。公共函数的文档与测试规范见 [AGENTS.md](AGENTS.md)。

## 常见问题

### 导入成功，但提示“还没有可分析的数据”

先查看导入预览或历史中的识别结果。只有账号报表会进入数据概览与趋势分析；通用表格只归档，笔记列表用于笔记分析。观看、互动、涨粉、发布四种账号报表均已支持；旧版本误分类的记录需要重新解析或重新导入，单纯更新代码不会自动修复历史记录。升级或修复后刷新页面，重新加载服务端数据。

### 手机提示登录成功，RedScope 仍显示二维码或未连接

在其他浏览器页面登录创作者中心不会自动连接 RedScope。必须扫描 RedScope 内生成的二维码，并等待 worker 识别登录、API 保存会话。检查 API 和 worker 日志以及 `/api/xhs/connection` 的登录后返回值；手机确认成功不代表服务端已保存会话。

### 自动同步入口显示“尚未配置”

检查 API 进程实际读取到的 `XHS_WORKER_URL` 和 `XHS_SESSION_KEY`，密钥解码后必须为 32 字节。本机 API 的 `localhost:8789` 只有在 worker 端口已映射到宿主机时才可达；Docker API 使用容器服务地址。配置修改后，本机进程需重新加载环境，Docker 需重新创建容器。

### API 无法启动，或页面提示服务不可用

先检查 `http://localhost:8787/api/health`、API 日志、数据库连接与存储桶访问。确认没有重复 API 进程争用端口或并发执行迁移。完整 Docker 模式与本机开发模式应选择一套 API。

### 图片分析或生成失败

检查模型密钥、额度、权限与视觉模型配置。内容工坊会显示模型 HTTP 状态或图片下载错误；纯图片素材需要可读取的图片和可用视觉模型。配置修复后重新生成，既有错误草稿不会自动更新。
