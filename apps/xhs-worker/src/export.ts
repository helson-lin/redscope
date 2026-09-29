import { readFile } from "node:fs/promises";
import type { Download, Locator, Page } from "playwright";
import {
  creatorOrigin,
  detectBlocker,
  gotoCreator,
  newCreatorContext,
  randomDelay,
} from "./browser.ts";

export type ExportRequest =
  | { kind: "reports"; reports: Array<"account-30-day" | "note-list"> }
  | {
      kind: "note-detail";
      note: { sourceItemId: string; title: string; publishedAt: string };
    };

type ExportedFile = {
  report: "account-30-day" | "note-list" | "note-detail";
  fileName: string;
  contentType: string;
  base64: string;
  noteSourceItemId: string | null;
};

type NoteInfo = { id: string; title: string; post_time: number };

const xlsxContentType =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

class BlockedError extends Error {
  readonly blocker: "login_required" | { reason: string };

  constructor(blocker: "login_required" | { reason: string }) {
    super("blocked");
    this.blocker = blocker;
  }
}

export async function runExport(storageState: string, request: ExportRequest) {
  const context = await newCreatorContext(storageState);
  const page = await context.newPage();
  let nickname: string | null = null;
  const noteInfos = new Map<string, NoteInfo>();
  page.on("response", async (response) => {
    const url = response.url();
    if (url.startsWith(`${creatorOrigin}/api/galaxy/user/info`)) {
      const body = (await response.json().catch(() => null)) as {
        data?: { userName?: unknown };
      } | null;
      if (typeof body?.data?.userName === "string")
        nickname = body.data.userName;
    } else if (url.includes("/datacenter/note/analyze/list")) {
      const body = (await response.json().catch(() => null)) as {
        data?: { note_infos?: NoteInfo[] };
      } | null;
      for (const note of body?.data?.note_infos ?? [])
        noteInfos.set(note.id, note);
    }
  });

  try {
    const files: ExportedFile[] = [];
    if (request.kind === "reports") {
      for (const report of request.reports) {
        // 两份报表之间留出拟人化间隔
        if (files.length) await randomDelay(1_000, 2_500);
        files.push(
          report === "account-30-day"
            ? await exportAccount30Day(page)
            : await exportNoteList(page),
        );
      }
    } else {
      files.push(await exportNoteDetail(page, request.note, noteInfos));
    }
    return {
      status: "ok" as const,
      nickname,
      storageState: JSON.stringify(await context.storageState()),
      files,
    };
  } catch (error) {
    if (error instanceof BlockedError) {
      return error.blocker === "login_required"
        ? { status: "login_required" as const }
        : { status: "needs_attention" as const, reason: error.blocker.reason };
    }
    // 超时等异常也可能是被拦截导致的，先看一眼页面再决定怎么报
    const blocker = await detectBlocker(page).catch(() => null);
    if (blocker === "login_required")
      return { status: "login_required" as const };
    if (blocker)
      return { status: "needs_attention" as const, reason: blocker.reason };
    throw error;
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function open(page: Page, path: string, ready: Locator) {
  await gotoCreator(page, path);
  // 等待就绪元素和登录页重定向二者之一，避免会话失效时白等超时
  // 落败的一方稍后会超时 reject，必须吞掉，否则是未处理的 rejection
  const outcome = await Promise.race(
    [
      ready.waitFor({ timeout: 30_000 }),
      page.waitForURL((url) => url.pathname.startsWith("/login"), {
        timeout: 30_000,
      }),
    ].map((wait) =>
      wait.then(
        () => null,
        (error: unknown) => error,
      ),
    ),
  );
  const blocker = await detectBlocker(page);
  if (blocker) throw new BlockedError(blocker);
  if (outcome) throw outcome;
}

// 平台先用 XHR 拉取文件再生成 blob: 链接触发下载，download.url() 只是 blob 地址，
// 所以用导出接口的响应来确认点到的是预期的报表。
async function captureDownload(
  page: Page,
  trigger: () => Promise<void>,
  exportApi: RegExp,
): Promise<{ download: Download; bytes: Buffer }> {
  const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
  const exportResponse = page.waitForResponse(
    (response) => exportApi.test(response.url()),
    { timeout: 30_000 },
  );
  // 点击前停顿一下，节奏不要呈固定间隔
  await randomDelay(300, 1_000);
  await trigger();
  const [download, response] = await Promise.all([
    downloadPromise,
    exportResponse,
  ]);
  if (!response.ok()) throw new Error(`导出接口返回 ${response.status()}`);
  const path = await download.path();
  return { download, bytes: await readFile(path) };
}

function toFile(
  report: ExportedFile["report"],
  result: { download: Download; bytes: Buffer },
  noteSourceItemId: string | null = null,
): ExportedFile {
  return {
    report,
    fileName: result.download.suggestedFilename(),
    contentType: xlsxContentType,
    base64: result.bytes.toString("base64"),
    noteSourceItemId,
  };
}

// 账号概览 → 笔记数据 / 观看数据 → 近30日 → 导出数据，得到「近30日观看数据」七张工作表
async function exportAccount30Day(page: Page) {
  const exportButton = page.getByText("导出数据", { exact: true }).first();
  await open(page, "/statistics/account/v2", exportButton);
  await page.getByText("近30日", { exact: true }).first().click();
  await randomDelay(1_500, 3_000);
  await exportButton.scrollIntoViewIfNeeded();
  const result = await captureDownload(
    page,
    () => exportButton.click(),
    /\/download\/creator\/datacenter\/account\/analyze/,
  );
  return toFile("account-30-day", result);
}

// 笔记分析默认只筛选近一个月；平台允许的最早日期约为半年前，点日历里最早可选的一天。
// 选中起始日后页面立即按「起始日 ~ 原结束日（今天）」刷新，不需要再点结束日期。
async function widenNoteRange(page: Page) {
  await page.getByText("笔记首发时间").click();
  const calendars = page.locator(
    ".d-daterangepicker-body .d-datepicker-calendar",
  );
  await calendars.first().waitFor({ timeout: 10_000 });
  const navIcon = (direction: "prev" | "next") =>
    calendars
      .first()
      .locator(".d-datepicker-header .d-icon")
      .nth(direction === "prev" ? 1 : 2);
  const selectable = calendars
    .first()
    .locator(".d-datepicker-cell.--color-text-title:not(.disabled)");

  for (let i = 0; i < 7; i += 1) {
    await navIcon("prev").click();
    await randomDelay(120, 350);
  }
  for (let i = 0; i < 8; i += 1) {
    if (await selectable.count()) {
      const listRefresh = page.waitForResponse(
        (response) => response.url().includes("/datacenter/note/analyze/list"),
        { timeout: 15_000 },
      );
      await selectable.first().click();
      await listRefresh;
      await page.keyboard.press("Escape");
      return;
    }
    await navIcon("next").click();
    await randomDelay(120, 350);
  }
  throw new Error("未找到可选的笔记起始日期");
}

async function openNoteAnalysis(page: Page) {
  await open(page, "/statistics/data-analysis", page.getByText("笔记首发时间"));
  await page
    .getByText("导出数据", { exact: true })
    .waitFor({ timeout: 15_000 });
  await widenNoteRange(page);
}

async function exportNoteList(page: Page) {
  await openNoteAnalysis(page);
  const result = await captureDownload(
    page,
    () => page.getByText("导出数据", { exact: true }).first().click(),
    /\/datacenter\/note\/analyze\/download/,
  );
  return toFile("note-list", result);
}

const normalizeTitle = (title: string) => title.trim().replace(/\s+/g, " ");

// 笔记没有平台原始 ID 可用，只能按「标题 + 发布时间」在列表接口的返回里找到 note_id。
// 导出文件的发布时间精度不稳定（有时秒数为 00），所以允许 2 分钟误差。
function findNote(
  noteInfos: Map<string, NoteInfo>,
  note: { title: string; publishedAt: string },
) {
  const publishedAt = new Date(note.publishedAt).getTime();
  const title = normalizeTitle(note.title);
  return [...noteInfos.values()].find(
    (info) =>
      normalizeTitle(info.title) === title &&
      Math.abs(info.post_time - publishedAt) < 2 * 60_000,
  );
}

async function exportNoteDetail(
  page: Page,
  note: { sourceItemId: string; title: string; publishedAt: string },
  noteInfos: Map<string, NoteInfo>,
) {
  await openNoteAnalysis(page);
  let match = findNote(noteInfos, note);

  // 列表每页 10 条，找不到就用「跳至」翻页，直到翻完或找到
  const totalText = await page
    .getByText(/共 \d+ 条/)
    .first()
    .textContent()
    .catch(() => null);
  const pages = Math.ceil(Number(totalText?.match(/\d+/)?.[0] ?? 0) / 10);
  for (let pageNumber = 2; !match && pageNumber <= pages; pageNumber += 1) {
    const jump = page.locator("input").last();
    const listRefresh = page.waitForResponse(
      (response) => response.url().includes("/datacenter/note/analyze/list"),
      { timeout: 15_000 },
    );
    await jump.fill(String(pageNumber));
    await jump.press("Enter");
    await listRefresh;
    await randomDelay(200, 600);
    match = findNote(noteInfos, note);
  }
  if (!match) throw new Error("在创作者中心近半年的笔记里没有找到这篇笔记");

  const exportButton = page.getByText("导出数据", { exact: true }).first();
  await open(
    page,
    `/statistics/note-detail?noteId=${encodeURIComponent(match.id)}`,
    exportButton,
  );
  await exportButton.scrollIntoViewIfNeeded();
  // 详情页有「基础数据」和「互动数据」两个导出，解析器支持的是基础数据
  const result = await captureDownload(
    page,
    () => exportButton.click(),
    /\/datacenter\/note\/basic\/data\/download/,
  );
  return toFile("note-detail", result, note.sourceItemId);
}
