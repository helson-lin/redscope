"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronDown, EyeOff, ExternalLink, Lightbulb, Plus, RefreshCw, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import {
  feedSourceKindLabels,
  feedSourceKindSchema,
  type FeedItem,
  type FeedSource,
  type FeedSourceKind,
  type FeedStatus,
} from "@redscope/contracts";
import { useDashboard } from "@/lib/dashboard/dashboard-context";
import {
  collectFeedSource,
  createFeedSource,
  deleteFeedSource,
  fetchFeedItems,
  fetchFeedSources,
  fetchFeedStatus,
  promoteFeedItem,
  startFeedJob,
  updateFeedItem,
  updateFeedSource,
} from "@/lib/import-api";
import { countFeedItems, defaultFeedSourceName, describeFeedSources, feedRelevanceTier, type FeedRelevanceTier, describeFeedRun, feedSourceGuides, filterFeedItems, type FeedItemFilter } from "@/lib/feeds";

const inputClass =
  "rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--brand-accent)]/50 focus:ring-2 focus:ring-[var(--brand-accent)]/15";

const relevanceTierClass: Record<FeedRelevanceTier, string> = {
  high: "bg-[var(--status-good-tint)] text-[var(--status-good-text)]",
  medium: "bg-[var(--status-warn-tint)] text-[var(--status-warn-text)]",
  low: "bg-[var(--surface-inset)] text-[var(--text-secondary)]",
};

const statusOptions: Array<{ key: FeedItemFilter["status"]; label: string }> = [
  { key: "new", label: "待选" },
  { key: "picked", label: "已选" },
  { key: "ignored", label: "已忽略" },
  { key: "all", label: "全部状态" },
];

/** 任务运行中轮询状态的间隔。 */
const pollIntervalMs = 3000;

function formatTime(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * 选题池页面：管理信息源（默认折叠），以卡片瀑布流（按宽度 1-3 列）查看采集到的内容（中文摘要、来源），默认只显示待选，可按状态和信息源筛选；
 * 手动触发采集与 AI 选题，把单条内容加入选题库、忽略或恢复。任务在后台运行，运行期间每 3 秒轮询一次状态，结束后刷新列表并提示结果。
 * 数据加载失败时显示错误文本；写操作结果通过 dashboard toast 反馈，失败时回滚。
 */
export function FeedBoard() {
  const { showToast } = useDashboard();
  const [sources, setSources] = useState<FeedSource[] | null>(null);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [status, setStatus] = useState<FeedStatus | null>(null);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState<FeedItemFilter>({ status: "new", sourceId: null });
  const showToastRef = useRef(showToast);
  useEffect(() => { showToastRef.current = showToast; }, [showToast]);

  const reload = useCallback(async () => {
    const [nextSources, nextItems, nextStatus] = await Promise.all([fetchFeedSources(), fetchFeedItems(), fetchFeedStatus()]);
    setSources(nextSources);
    setItems(nextItems);
    setStatus(nextStatus);
  }, []);

  useEffect(() => {
    reload().catch((cause) => setLoadError(cause instanceof Error ? cause.message : "加载选题池失败"));
  }, [reload]);

  // 有任务在运行时轮询状态；任务结束后刷新列表并提示结果
  const running = status?.running ?? null;
  const runningSourceId = status?.runningSourceId ?? null;
  const runningSourceName = sources?.find((source) => source.id === runningSourceId)?.name ?? null;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      const next = await fetchFeedStatus().catch(() => null);
      if (!next || next.running) return;
      clearInterval(timer);
      await reload().catch(() => setStatus(next));
      const run = running === "collect" ? next.lastCollect : next.lastPick;
      showToastRef.current({
        title: running === "collect" ? (runningSourceName ? `「${runningSourceName}」采集完成` : "采集完成") : "AI 选题完成",
        description: describeFeedRun(run),
        status: run?.status === "failed" ? "error" : "success",
      });
    }, pollIntervalMs);
    return () => clearInterval(timer);
  }, [running, runningSourceName, reload]);

  function fail(title: string, cause: unknown) {
    showToast({ title, description: cause instanceof Error ? cause.message : "请稍后重试", status: "error" });
  }

  async function start(kind: "collect" | "pick") {
    try {
      setStatus(await startFeedJob(kind));
    } catch (cause) {
      fail(kind === "collect" ? "无法开始采集" : "无法开始选题", cause);
    }
  }

  async function collectSource(source: FeedSource) {
    try {
      setStatus(await collectFeedSource(source.id));
    } catch (cause) {
      fail(`无法采集「${source.name}」`, cause);
    }
  }

  async function patchSource(source: FeedSource, update: Partial<Pick<FeedSource, "enabled" | "weight">>) {
    if (!sources) return;
    const previous = sources;
    setSources(sources.map((item) => (item.id === source.id ? { ...item, ...update } : item)));
    try {
      const saved = await updateFeedSource(source.id, update);
      setSources((current) => current?.map((item) => (item.id === saved.id ? saved : item)) ?? null);
    } catch (cause) {
      setSources(previous);
      fail("信息源更新失败", cause);
    }
  }

  async function removeSource(source: FeedSource) {
    if (!sources || !window.confirm(`删除信息源「${source.name}」？已采集的内容会保留。`)) return;
    const previous = sources;
    setSources(sources.filter((item) => item.id !== source.id));
    try {
      await deleteFeedSource(source.id);
    } catch (cause) {
      setSources(previous);
      fail("删除失败", cause);
    }
  }

  async function setItemStatus(item: FeedItem, next: "new" | "ignored") {
    const previous = items;
    setItems(items.map((entry) => (entry.id === item.id ? { ...entry, status: next } : entry)));
    try {
      const saved = await updateFeedItem(item.id, next);
      setItems((current) => current.map((entry) => (entry.id === saved.id ? saved : entry)));
    } catch (cause) {
      setItems(previous);
      fail("操作失败", cause);
    }
  }

  async function promote(item: FeedItem) {
    try {
      const { topicId, created } = await promoteFeedItem(item.id);
      setItems((current) => current.map((entry) => (entry.id === item.id ? { ...entry, status: "picked", topicId } : entry)));
      showToast({ title: created ? "已加入选题库" : "选题库已有同名选题", status: created ? "success" : "info" });
    } catch (cause) {
      fail("加入选题库失败", cause);
    }
  }

  if (!sources || !status) {
    return (
      <p className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-5 py-4 text-sm text-[var(--muted-foreground)]">
        {loadError || "正在加载选题池…"}
      </p>
    );
  }

  const counts = countFeedItems(items);
  const visible = filterFeedItems(items, filter);
  const hasEnabledSource = sources.some((source) => source.enabled);

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">选题池</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            定时从信息源采集内容、去重并写中文摘要，每天由 AI 挑出 3–5 个值得写的选题放进选题库。
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => void start("collect")}
            disabled={Boolean(running) || !hasEnabledSource}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`size-3.5 ${running === "collect" && !runningSourceId ? "animate-spin" : ""}`} />
            {running === "collect" && !runningSourceId ? "采集中…" : "全部采集"}
          </button>
          <button
            type="button"
            onClick={() => void start("pick")}
            disabled={Boolean(running) || !status.modelConfigured}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-2 text-sm text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Sparkles className="size-3.5" />
            {running === "pick" ? "选题中…" : "AI 选题"}
          </button>
        </div>
      </div>

      <dl className="grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-[var(--text-faint)]">上次采集{status.lastCollect ? ` · ${formatTime(status.lastCollect.startedAt)}` : ""}</dt>
          <dd className="mt-0.5 text-[var(--text-body)]">{describeFeedRun(status.lastCollect)}</dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--text-faint)]">上次选题{status.lastPick ? ` · ${formatTime(status.lastPick.startedAt)}` : ""}</dt>
          <dd className="mt-0.5 text-[var(--text-body)]">{describeFeedRun(status.lastPick)}</dd>
        </div>
        <div>
          <dt className="text-xs text-[var(--text-faint)]">自动运行</dt>
          <dd className="mt-0.5 text-[var(--text-body)]">
            {status.nextCollectAt
              ? `下次采集 ${formatTime(status.nextCollectAt)}${status.modelConfigured ? `，每天 ${status.autoPickHour} 点后自动选题一次` : ""}`
              : "定时采集未开启"}
          </dd>
        </div>
        {!status.modelConfigured && (
          <p className="text-xs text-[var(--status-warn-text)] sm:col-span-3">
            未配置文本模型（DEEPSEEK_API_KEY 或 CONTENT_AI_API_KEY）：只采集原文，不写摘要，也不能 AI 选题。
          </p>
        )}
      </dl>

      <SourcePanel sources={sources} onAdded={(source) => setSources((current) => (current?.some((item) => item.id === source.id) ? current : [...(current ?? []), source]))} onPatch={patchSource} onRemove={removeSource} onError={fail} onCollect={collectSource} busy={Boolean(running)} collectingId={running === "collect" ? runningSourceId : null} />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filter.status}
            onChange={(event) => setFilter({ ...filter, status: event.target.value as FeedItemFilter["status"] })}
            aria-label="按状态筛选内容"
            className={`${inputClass} h-8`}
          >
            {statusOptions.map((option) => (
              <option key={option.key} value={option.key}>{option.label}（{counts[option.key]}）</option>
            ))}
          </select>
          {sources.length > 1 && (
            <select
              value={filter.sourceId ?? "__all"}
              onChange={(event) => setFilter({ ...filter, sourceId: event.target.value === "__all" ? null : event.target.value })}
              aria-label="按信息源筛选"
              className={`${inputClass} h-8`}
            >
              <option value="__all">全部信息源</option>
              {sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
            </select>
          )}
          <p className="text-xs text-[var(--text-faint)]">最近 7 天采集的内容，共 {visible.length} 条</p>
        </div>

        {visible.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[var(--border-strong)] px-5 py-10 text-center text-sm text-[var(--muted-foreground)]">
            {items.length
              ? "当前筛选下没有内容。"
              : sources.length
                ? "最近 7 天还没有采集到内容。点击「全部采集」试试。"
                : "先添加信息源，例如 Hacker News、关注领域的 Reddit 版块或博客 RSS。"}
          </p>
        ) : (
          <ul className="gap-3 sm:columns-2 xl:columns-3 [&>li]:mb-3">
            {visible.map((item) => (
              <li key={item.id} className="break-inside-avoid rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
                <FeedItemCard item={item} onPromote={() => void promote(item)} onStatus={(next) => void setItemStatus(item, next)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * 信息源面板：默认折叠成一行概要（数量、启用数、失败数）；展开后列出信息源（启用开关、权重、上次采集结果）并提供添加表单。
 * 还没有信息源时默认展开，方便直接添加。
 * @param props.onCollect 手动采集单个信息源。
 * @param props.busy 是否有采集或选题任务在运行（运行时禁用单源采集按钮）。
 * @param props.collectingId 正在单独采集的信息源 id，对应按钮显示为采集中。
 * @param props.defaultOpen 可选，初始是否展开；默认在没有信息源时展开。
 * @param props.sources 信息源列表。
 * @param props.onAdded 添加成功（或命中已有信息源）后的回调。
 * @param props.onPatch 修改启用状态或权重。
 * @param props.onRemove 删除信息源。
 * @param props.onError 添加失败时的提示回调。
 */
export function SourcePanel({
  sources,
  onAdded,
  onPatch,
  onRemove,
  onError,
  onCollect,
  busy,
  collectingId,
  defaultOpen,
}: {
  sources: FeedSource[];
  onAdded: (source: FeedSource) => void;
  onPatch: (source: FeedSource, update: Partial<Pick<FeedSource, "enabled" | "weight">>) => void;
  onRemove: (source: FeedSource) => void;
  onError: (title: string, cause: unknown) => void;
  onCollect: (source: FeedSource) => void;
  busy: boolean;
  collectingId: string | null;
  defaultOpen?: boolean;
}) {
  const [kind, setKind] = useState<FeedSourceKind>("hackernews");
  const [target, setTarget] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(defaultOpen ?? sources.length === 0);
  const guide = feedSourceGuides[kind];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || (!guide.optional && !target.trim())) return;
    setSaving(true);
    try {
      const { source } = await createFeedSource({ kind, target, name: name.trim() || defaultFeedSourceName(kind, target) });
      onAdded(source);
      setTarget("");
      setName("");
    } catch (cause) {
      onError("添加信息源失败", cause);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="feed-source-panel"
        className={`flex w-full items-center gap-3 px-4 py-3 text-left ${open ? "border-b border-[var(--border)]" : ""}`}
      >
        <h2 className="text-sm font-medium text-[var(--foreground)]">信息源</h2>
        <span className={`min-w-0 flex-1 truncate text-xs ${sources.some((source) => source.enabled && source.lastError) ? "text-[var(--status-critical-text)]" : "text-[var(--text-faint)]"}`}>
          {describeFeedSources(sources)}
        </span>
        <span className="hidden text-xs text-[var(--text-faint)] sm:inline">{open ? "收起" : "管理"}</span>
        <ChevronDown className={`size-4 shrink-0 text-[var(--text-faint)] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id="feed-source-panel">
          <p className="px-4 pt-3 text-xs text-[var(--text-faint)]">权重越高，选题时越优先参考。</p>
          {sources.length > 0 && (
            <ul className="divide-y divide-[var(--border)]">
              {sources.map((source) => (
                <li key={source.id} className="flex items-center gap-3 px-4 py-3">
                  <label className="flex items-center">
                    <input
                      type="checkbox"
                      checked={source.enabled}
                      onChange={(event) => onPatch(source, { enabled: event.target.checked })}
                      aria-label={`启用信息源「${source.name}」`}
                      className="size-4 accent-[var(--primary)]"
                    />
                  </label>
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-sm ${source.enabled ? "text-[var(--foreground)]" : "text-[var(--muted-foreground)]"}`}>
                      <span className="mr-1.5 rounded bg-[var(--surface-inset)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">{feedSourceKindLabels[source.kind]}</span>
                      {source.name}
                    </p>
                    <p className={`mt-0.5 truncate text-xs ${source.lastError ? "text-[var(--status-critical-text)]" : "text-[var(--text-faint)]"}`}>
                      {source.lastError
                        ? `上次采集失败：${source.lastError}`
                        : source.lastFetchedAt
                          ? `${formatTime(source.lastFetchedAt)} 采集，新增 ${source.lastNewCount} 条`
                          : "还没有采集过"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <select
                      value={source.weight}
                      onChange={(event) => onPatch(source, { weight: Number(event.target.value) })}
                      aria-label={`信息源「${source.name}」的权重`}
                      className={`${inputClass} h-8 text-xs`}
                    >
                      {[1, 2, 3, 4, 5].map((weight) => <option key={weight} value={weight}>权重 {weight}</option>)}
                    </select>
                    <button
                      type="button"
                      onClick={() => onCollect(source)}
                      disabled={busy}
                      aria-label={`立即采集信息源「${source.name}」`}
                      title="立即采集这个信息源"
                      className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-inset)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw className={`size-3.5 ${collectingId === source.id ? "animate-spin" : ""}`} />
                      <span className="hidden sm:inline">{collectingId === source.id ? "采集中" : "采集"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(source)}
                      aria-label={`删除信息源「${source.name}」`}
                      className="rounded-lg p-2 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--status-critical-text)]"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={submit} className={`flex flex-wrap items-end gap-2 px-4 py-3 ${sources.length ? "border-t border-[var(--border)]" : ""}`}>
            <label className="flex flex-col gap-1 text-xs text-[var(--muted-foreground)]">
              <span>类型</span>
              <select value={kind} onChange={(event) => { setKind(event.target.value as FeedSourceKind); setTarget(""); }} className={`${inputClass} h-9 w-36`}>
                {feedSourceKindSchema.options.map((option) => <option key={option} value={option}>{feedSourceKindLabels[option]}</option>)}
              </select>
            </label>
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-[var(--muted-foreground)]">
              <span>{guide.targetLabel}{guide.optional && <span className="text-[var(--text-faint)]"> 选填</span>}</span>
              <input value={target} maxLength={500} required={!guide.optional} onChange={(event) => setTarget(event.target.value)} placeholder={guide.placeholder} className={`${inputClass} h-9 w-full`} />
            </label>
            <label className="flex w-40 flex-col gap-1 text-xs text-[var(--muted-foreground)]">
              <span>名称 <span className="text-[var(--text-faint)]">选填</span></span>
              <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder={defaultFeedSourceName(kind, target)} className={`${inputClass} h-9 w-full`} />
            </label>
            <button
              type="submit"
              disabled={saving || (!guide.optional && !target.trim())}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 text-sm text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Plus className="size-3.5" />
              {saving ? "添加中…" : "添加信息源"}
            </button>
            <p className="w-full text-xs text-[var(--text-faint)]">{guide.hint}</p>
          </form>
        </div>
      )}
    </section>
  );
}

/**
 * 列表中的采集内容卡片：标题链接到原文，展示来源、时间、与账号的相关度及理由（自动忽略的会注明）、中文摘要（没有时显示原文摘录）和标签，
 * 待选内容可以加入选题库或忽略，已忽略的可以恢复，已选的链接到选题库。
 * @param props.item 内容。
 * @param props.onPromote 加入选题库。
 * @param props.onStatus 忽略（ignored）或恢复（new）。
 */
export function FeedItemCard({ item, onPromote, onStatus }: { item: FeedItem; onPromote: () => void; onStatus: (status: "new" | "ignored") => void }) {
  const body = item.summary ?? item.excerpt;
  return (
    <article className={`space-y-2 ${item.status === "ignored" ? "opacity-60" : ""}`}>
      <div>
      <a href={item.url} target="_blank" rel="noopener noreferrer" className="group inline-flex items-start gap-1 text-sm font-medium leading-5 text-[var(--foreground)] hover:underline">
        <span>{item.title}</span>
        <ExternalLink className="mt-1 size-3 shrink-0 text-[var(--text-faint)] group-hover:text-[var(--text-secondary)]" />
      </a>
      <p className="mt-0.5 text-xs text-[var(--text-faint)]">
        {item.sourceName}
        {item.author ? ` · ${item.author}` : ""}
        {" · "}
        {formatTime(item.publishedAt ?? item.fetchedAt)}
        {!item.summary && item.excerpt ? " · 原文摘录" : ""}
      </p>
      </div>
      {item.relevance !== null && (
        <p className="flex items-start gap-1.5 text-xs leading-5">
          <span
            title="与账号画像的相关度（满分 10，摘要时由 AI 判断）"
            className={`shrink-0 whitespace-nowrap rounded-md px-1.5 font-semibold tabular-nums ${relevanceTierClass[feedRelevanceTier(item.relevance)]}`}
          >
            相关度 {item.relevance}
          </span>
          {item.relevanceReason && (
            <span className="min-w-0 text-[var(--text-secondary)]">
              {item.status === "ignored" && feedRelevanceTier(item.relevance) === "low" ? `已自动忽略：${item.relevanceReason}` : item.relevanceReason}
            </span>
          )}
        </p>
      )}
      {body && <p className="line-clamp-4 whitespace-pre-line text-xs leading-5 text-[var(--text-body)]">{body}</p>}
      {item.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {item.tags.map((tag) => <span key={tag} className="rounded-full bg-[var(--surface-inset)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">{tag}</span>)}
        </div>
      )}
      <div className="flex items-center justify-end gap-1.5 pt-1">
        {item.status === "new" && (
          <>
            <button type="button" onClick={() => onStatus("ignored")} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]">
              <EyeOff className="size-3" />
              忽略
            </button>
            <button type="button" onClick={onPromote} className="flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]">
              <Lightbulb className="size-3" />
              加入选题库
            </button>
          </>
        )}
        {item.status === "ignored" && (
          <button type="button" onClick={() => onStatus("new")} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]">
            <RotateCcw className="size-3" />
            恢复
          </button>
        )}
        {item.status === "picked" && (
          <Link href="/topics" className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]">
            <Lightbulb className="size-3" />
            已在选题库
          </Link>
        )}
      </div>
    </article>
  );
}
