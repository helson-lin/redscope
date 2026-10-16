import { serve } from "@hono/node-server";
import {
  accountProfileUpdateSchema,
  appSettingsUpdateSchema,
  contentItemUpdateSchema,
  xhsImportResultSchema,
} from "@redscope/contracts";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { analyzeContentItem } from "./analyze.ts";
import { createStudioRoutes } from "./content-studio.ts";
import { buildStudioAccountContext } from "./studio-context.ts";
import { createTopicRoutes } from "./topics.ts";
import { createPublishedRoutes, trackDrafts } from "./published.ts";
import { dbPublishedStore } from "./published-store.ts";
import { createDraftRoutes } from "./drafts.ts";
import { createFeedRoutes, createFeedRunner, startFeedScheduler } from "./feeds.ts";
import { dbFeedStore } from "./feed-store.ts";
import {
  chatRequestSchema,
  chatWithAccount,
  chatWithAccountStream,
} from "./chat.ts";
import {
  backfillContentItemIds,
  createTopic,
  deleteStudioDraft,
  deleteTopic,
  getAccountProfile,
  getAppSettings,
  getStudioDraftContent,
  getContentItem,
  getContentItemTimeline,
  getImportContentGrowth,
  getImportContentItems,
  getLatestImport,
  getLatestNoteDetail,
  listImports,
  listStudioDraftSummaries,
  listTopics,
  markContentItemAnalysisFailed,
  migrate,
  pool,
  saveContentItemAnalysis,
  saveStudioDraftContent,
  setContentItemAnalysisQueued,
  updateAccountProfile,
  updateAppSettings,
  updateContentItem,
  updateTopic,
} from "./db.ts";
import { sendTestBarkNotification } from "./fluctuation.ts";
import { maxImportFileBytes, persistImport } from "./ingest.ts";
import {
  checkObjectStorage,
  deleteStoredObject,
  getStoredObject,
  readStudioAsset,
  uploadStudioAsset,
  uploadContentCover,
} from "./storage.ts";
import {
  disconnect,
  getConnection,
  pollLogin,
  startLogin,
  startSyncScheduler,
  triggerNoteSync,
  triggerSync,
  type TriggerResult,
} from "./xhs-sync.ts";
import {
  authGuard,
  clearSessionCookie,
  getSessionUser,
  setSessionCookie,
  verifyCredentials,
} from "./auth.ts";

const app = new Hono();

app.use(logger());
app.use(
  "/api/*",
  cors({
    origin: (origin) => origin || "*",
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type"],
  }),
);

app.use("/api/*", authGuard);
app.route(
  "/api/studio",
  createStudioRoutes({
    assets: { save: uploadStudioAsset, read: readStudioAsset },
    loadAccountContext: async () => {
      const [profile, notes, records] = await Promise.all([
        getAccountProfile(),
        getLatestImport("xiaohongshu-note-list"),
        dbPublishedStore.listRecords(),
      ]);
      const items = notes?.contentItems ?? [];
      const linked = records.filter((record) => record.status === "linked");
      return buildStudioAccountContext(
        profile,
        items,
        new Date(),
        trackDrafts(linked, items, new Date()),
      );
    },
  }),
);

app.get("/api/health", async (context) => {
  await pool.query("SELECT 1");
  return context.json({ status: "ok" });
});

app.post("/api/auth/login", async (context) => {
  const body = (await context.req.json().catch(() => null)) as {
    username?: unknown;
    password?: unknown;
  } | null;
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!username || !password)
    return context.json({ error: "请输入账号和密码" }, 400);

  const user = verifyCredentials(username, password);
  if (!user) return context.json({ error: "账号或密码不正确" }, 401);
  setSessionCookie(context, user);
  return context.json({ data: { user } });
});

app.post("/api/auth/logout", (context) => {
  clearSessionCookie(context);
  return context.json({ data: { ok: true } });
});

app.get("/api/auth/session", (context) => {
  const user = getSessionUser(context);
  if (!user) return context.json({ error: "未登录" }, 401);
  return context.json({ data: { user } });
});

// 画像只是给 AI 的补充上下文，读取失败不应阻断诊断和对话。
async function loadProfileForAi() {
  return getAccountProfile().catch((error) => {
    console.error("Failed to load account profile", error);
    return null;
  });
}

app.post("/api/chat", async (context) => {
  if (!process.env.DEEPSEEK_API_KEY)
    return context.json({ error: "未配置 DEEPSEEK_API_KEY" }, 400);
  const body = await context.req.json().catch(() => null);
  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success)
    return context.json(
      { error: "对话内容格式不正确", details: parsed.error.flatten() },
      400,
    );

  try {
    return context.json({
      data: {
        content: await chatWithAccount(parsed.data, await loadProfileForAi()),
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "AI 服务暂时不可用";
    return context.json({ error: message }, 502);
  }
});

app.post("/api/chat/stream", async (context) => {
  if (!process.env.DEEPSEEK_API_KEY)
    return context.json({ error: "未配置 DEEPSEEK_API_KEY" }, 400);
  const body = await context.req.json().catch(() => null);
  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success)
    return context.json(
      { error: "对话内容格式不正确", details: parsed.error.flatten() },
      400,
    );

  try {
    const stream = await chatWithAccountStream(
      parsed.data,
      await loadProfileForAi(),
    );
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "AI 服务暂时不可用";
    return context.json({ error: message }, 502);
  }
});

app.get("/api/imports", async (context) =>
  context.json({ data: await listImports() }),
);

app.get("/api/imports/latest", async (context) => {
  const source = context.req.query("source");
  const allowedSources = [
    "xiaohongshu-30-day",
    "xiaohongshu-note-list",
    "xiaohongshu-note-detail",
    "generic-spreadsheet",
  ] as const;
  if (
    source &&
    !allowedSources.includes(source as (typeof allowedSources)[number])
  ) {
    return context.json({ error: "不支持的数据来源" }, 400);
  }
  const data = await getLatestImport(
    source as (typeof allowedSources)[number] | undefined,
  );
  return data
    ? context.json({ data })
    : context.json({ error: "暂无导入数据" }, 404);
});

app.post("/api/imports", async (context) => {
  const declaredLength = Number(context.req.header("content-length") ?? 0);
  if (declaredLength > 25 * 1024 * 1024) {
    return context.json({ error: "上传内容超过 25 MB" }, 413);
  }

  const body = await context.req.parseBody().catch(() => null);
  const file = body?.file;
  const payload = body?.payload;
  if (!(file instanceof File) || typeof payload !== "string") {
    return context.json({ error: "请同时提交原始文件和解析结果" }, 400);
  }
  if (!/\.(xlsx|xls|csv)$/i.test(file.name) || file.size > maxImportFileBytes) {
    return context.json(
      { error: "仅支持 20 MB 以内的 XLSX、XLS 或 CSV 文件" },
      400,
    );
  }

  let decodedPayload: unknown;
  try {
    decodedPayload = JSON.parse(payload);
  } catch {
    return context.json({ error: "解析结果不是有效的 JSON" }, 400);
  }
  const parsed = xhsImportResultSchema.safeParse(decodedPayload);
  if (!parsed.success) {
    return context.json(
      { error: "导入数据格式不正确", details: parsed.error.flatten() },
      400,
    );
  }
  if (
    parsed.data.fileName !== file.name ||
    parsed.data.fileSize !== file.size
  ) {
    return context.json({ error: "原始文件与解析结果不一致" }, 400);
  }

  const persisted = await persistImport(
    parsed.data,
    {
      bytes: new Uint8Array(await file.arrayBuffer()),
      contentType: file.type || "application/octet-stream",
    },
    "manual",
  );
  return context.json({ data: persisted }, 201);
});

app.get("/api/xhs/connection", async (context) =>
  context.json({ data: await getConnection() }),
);

app.delete("/api/xhs/connection", async (context) => {
  await disconnect();
  return context.json({ data: await getConnection() });
});

app.post("/api/xhs/login", async (context) => {
  try {
    return context.json({ data: await startLogin() }, 201);
  } catch (error) {
    console.error("xhs login start failed", error);
    return context.json({ error: "暂时无法获取登录二维码，请稍后重试" }, 502);
  }
});

app.get("/api/xhs/login/:attemptId", async (context) => {
  try {
    return context.json({
      data: await pollLogin(context.req.param("attemptId")),
    });
  } catch (error) {
    console.error("xhs login poll failed", error);
    return context.json({ error: "登录状态查询失败，请重新扫码" }, 502);
  }
});

const syncErrors: Record<
  Exclude<TriggerResult, "started">,
  { message: string; status: 400 | 404 | 409 }
> = {
  busy: { message: "正在同步，请稍候", status: 409 },
  not_connected: { message: "请先扫码连接小红书账号", status: 400 },
  disabled: { message: "自动同步服务尚未配置", status: 400 },
  note_not_found: { message: "未找到对应笔记", status: 404 },
};

async function respondToTrigger(context: Context, result: TriggerResult) {
  if (result === "started")
    return context.json({ data: await getConnection() }, 202);
  const error = syncErrors[result];
  return context.json({ error: error.message }, error.status);
}

app.post("/api/xhs/sync", async (context) =>
  respondToTrigger(context, await triggerSync("manual")),
);

app.post("/api/xhs/notes/:itemId/sync", async (context) =>
  respondToTrigger(context, await triggerNoteSync(context.req.param("itemId"))),
);

app.patch("/api/imports/:importId/content-items/:itemId", async (context) => {
  const importId = context.req.param("importId");
  const itemId = context.req.param("itemId");
  const current = await getContentItem(importId, itemId);
  if (!current) return context.json({ error: "未找到对应笔记" }, 404);

  const declaredLength = Number(context.req.header("content-length") ?? 0);
  if (declaredLength > 9 * 1024 * 1024)
    return context.json({ error: "上传内容超过 9 MB" }, 413);
  const body = await context.req.parseBody().catch(() => null);
  const payload = body?.payload;
  const cover = body?.cover;
  if (typeof payload !== "string")
    return context.json({ error: "缺少笔记编辑数据" }, 400);

  let decodedPayload: unknown;
  try {
    decodedPayload = JSON.parse(payload);
  } catch {
    return context.json({ error: "笔记编辑数据不是有效的 JSON" }, 400);
  }
  const parsed = contentItemUpdateSchema.safeParse(decodedPayload);
  if (!parsed.success)
    return context.json(
      { error: "笔记编辑数据格式不正确", details: parsed.error.flatten() },
      400,
    );

  let storedCover;
  if (cover !== undefined) {
    if (
      !(cover instanceof File) ||
      !["image/jpeg", "image/png", "image/webp"].includes(cover.type) ||
      cover.size > 8 * 1024 * 1024
    ) {
      return context.json(
        { error: "封面仅支持 8 MB 以内的 JPG、PNG 或 WebP 图片" },
        400,
      );
    }
    storedCover = await uploadContentCover({
      importId,
      itemId,
      name: cover.name,
      contentType: cover.type,
      bytes: new Uint8Array(await cover.arrayBuffer()),
    });
  }

  try {
    const updated = await updateContentItem(
      importId,
      itemId,
      parsed.data,
      storedCover,
    );
    if (!updated) {
      if (storedCover)
        await deleteStoredObject(storedCover.key).catch(() => undefined);
      return context.json({ error: "未找到对应笔记" }, 404);
    }
    if (
      storedCover &&
      current.cover?.key &&
      current.cover.key !== storedCover.key
    ) {
      await deleteStoredObject(current.cover.key).catch((error) =>
        console.error("Failed to clean up old cover", error),
      );
    }
    return context.json({ data: updated });
  } catch (error) {
    if (storedCover)
      await deleteStoredObject(storedCover.key).catch((cleanupError) =>
        console.error("Failed to clean up uploaded cover", cleanupError),
      );
    throw error;
  }
});

app.get("/api/imports/:importId/content-growth", async (context) => {
  const growth = await getImportContentGrowth(context.req.param("importId"));
  if (!growth) return context.json({ error: "未找到对应导入" }, 404);
  return context.json({ data: growth });
});

app.get("/api/imports/:importId/content-items/:itemId", async (context) => {
  const item = await getContentItem(
    context.req.param("importId"),
    context.req.param("itemId"),
  );
  if (!item) return context.json({ error: "未找到对应笔记" }, 404);
  return context.json({ data: item });
});

app.post(
  "/api/imports/:importId/content-items/:itemId/analyze",
  async (context) => {
    const importId = context.req.param("importId");
    const itemId = context.req.param("itemId");
    const item = await getContentItem(importId, itemId);
    if (!item) return context.json({ error: "未找到对应笔记" }, 404);
    if (!process.env.DEEPSEEK_API_KEY)
      return context.json({ error: "未配置 DEEPSEEK_API_KEY" }, 400);

    const queued = await setContentItemAnalysisQueued(importId, itemId);

    void (async () => {
      try {
        const [importItems, growth, noteDetail, profile] = await Promise.all([
          getImportContentItems(importId),
          getImportContentGrowth(importId),
          getLatestNoteDetail(itemId),
          loadProfileForAi(),
        ]);
        const result = await analyzeContentItem(item, importItems, {
          growth: growth ?? undefined,
          noteDetail,
          profile,
        });
        await saveContentItemAnalysis(importId, itemId, {
          agentAnalysis: {
            summary: result.summary,
            strengths: result.strengths,
            issues: result.issues,
            titleAdvice: result.titleAdvice,
          },
          topicSuggestions: result.topicSuggestions,
          tags: result.tags,
        });
      } catch (error) {
        console.error("Content item analysis failed", error);
        await markContentItemAnalysisFailed(
          importId,
          itemId,
          error instanceof Error ? error.message : String(error),
        );
      }
    })();

    return context.json({ data: queued }, 202);
  },
);

app.get("/api/content-items/:itemId/timeline", async (context) => {
  const timeline = await getContentItemTimeline(context.req.param("itemId"));
  if (!timeline.length) return context.json({ error: "未找到对应笔记" }, 404);
  return context.json({ data: timeline });
});

app.get("/api/content-items/:itemId/note-detail", async (context) => {
  const detail = await getLatestNoteDetail(context.req.param("itemId"));
  if (!detail)
    return context.json({ error: "未找到该笔记的单篇数据明细" }, 404);
  return context.json({ data: detail });
});

app.get(
  "/api/imports/:importId/content-items/:itemId/cover",
  async (context) => {
    const item = await getContentItem(
      context.req.param("importId"),
      context.req.param("itemId"),
    );
    if (!item?.cover) return context.json({ error: "该笔记尚未上传封面" }, 404);
    const object = await getStoredObject(item.cover.key);
    if (!object.Body) return context.json({ error: "封面文件不存在" }, 404);
    const stream = object.Body.transformToWebStream();
    return new Response(stream as unknown as BodyInit, {
      headers: {
        "Content-Type": object.ContentType ?? item.cover.contentType,
        ...(object.ContentLength === undefined
          ? {}
          : { "Content-Length": String(object.ContentLength) }),
        ...(object.ETag ? { ETag: object.ETag } : {}),
        "Cache-Control": "private, max-age=300",
      },
    });
  },
);

app.get("/api/settings", async (context) =>
  context.json({ data: await getAppSettings() }),
);

app.patch("/api/settings", async (context) => {
  const body = await context.req.json().catch(() => null);
  const parsed = appSettingsUpdateSchema.safeParse(body);
  if (!parsed.success)
    return context.json(
      { error: "设置格式不正确", details: parsed.error.flatten() },
      400,
    );
  return context.json({ data: await updateAppSettings(parsed.data) });
});

app.route(
  "/api/topics",
  createTopicRoutes({
    listTopics,
    createTopic,
    updateTopic,
    deleteTopic,
    getAccountProfile,
  }),
);

app.route("/api/published", createPublishedRoutes(dbPublishedStore));
const feedRunner = createFeedRunner(dbFeedStore);
app.route("/api/feeds", createFeedRoutes(dbFeedStore, feedRunner));
app.route(
  "/api/drafts",
  createDraftRoutes({
    saveContent: saveStudioDraftContent,
    listSummaries: listStudioDraftSummaries,
    getContent: getStudioDraftContent,
    deleteDraft: deleteStudioDraft,
  }),
);

app.get("/api/account-profile", async (context) =>
  context.json({ data: await getAccountProfile() }),
);

app.patch("/api/account-profile", async (context) => {
  const body = await context.req.json().catch(() => null);
  const parsed = accountProfileUpdateSchema.safeParse(body);
  if (!parsed.success)
    return context.json(
      { error: "账号画像格式不正确", details: parsed.error.flatten() },
      400,
    );
  return context.json({ data: await updateAccountProfile(parsed.data) });
});

app.post("/api/settings/webhook/test", async (context) => {
  const body = (await context.req.json().catch(() => null)) as {
    webhookUrl?: unknown;
  } | null;
  const webhookUrl =
    typeof body?.webhookUrl === "string" ? body.webhookUrl : "";
  if (!webhookUrl) return context.json({ error: "请先填写 Webhook 地址" }, 400);
  try {
    await sendTestBarkNotification(webhookUrl);
    return context.json({ data: { ok: true } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "发送失败";
    return context.json({ error: message }, 502);
  }
});

app.onError((error, context) => {
  console.error(error);
  return context.json({ error: "服务暂时不可用" }, 500);
});

const port = Number(process.env.PORT ?? 8787);

await migrate();
const backfilledCount = await backfillContentItemIds();
if (backfilledCount)
  console.log(`Backfilled ${backfilledCount} content item ids`);
await checkObjectStorage();
await startSyncScheduler();
await startFeedScheduler(dbFeedStore, feedRunner);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`RedScope API listening on http://localhost:${info.port}`);
});

const shutdown = async () => {
  await pool.end();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
