"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Link2, RefreshCw, Unlink, X } from "lucide-react";
import { studioSourceKindLabels, type ContentItem, type TrackedDraft } from "@redscope/contracts";
import { useDashboard } from "@/lib/dashboard/dashboard-context";
import {
  fetchLatestImport,
  fetchTrackedDrafts,
  linkTrackedDraft,
  matchTrackedDrafts,
  rejectTrackedDraft,
  unlinkTrackedDraft,
} from "@/lib/import-api";
import { formatPercentile, groupTrackedDrafts } from "@/lib/published";

const buttonClass =
  "inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-60";

function date(value: string) {
  return new Date(value).toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}

function traits(draft: TrackedDraft) {
  return [studioSourceKindLabels[draft.sourceKind], ...(draft.ownWork ? ["自己的作品"] : []), ...(draft.hasCards ? ["带卡片"] : [])].join(" · ");
}

/**
 * 发布追踪页面：列出内容工坊记录的草稿，确认或否决标题相似的关联建议，查看已发布笔记的表现，
 * 手动关联或取消关联，以及按最新笔记列表重新匹配。
 * 数据加载失败时显示错误文本；写操作结果通过 dashboard toast 反馈。
 */
export function PublishedTracker() {
  const { showToast } = useDashboard();
  const [drafts, setDrafts] = useState<TrackedDraft[] | null>(null);
  const [notes, setNotes] = useState<ContentItem[]>([]);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [manual, setManual] = useState<Record<string, string>>({});

  async function load() {
    const [list, latest] = await Promise.all([fetchTrackedDrafts(), fetchLatestImport("xiaohongshu-note-list").catch(() => null)]);
    setDrafts(list);
    setNotes(latest?.contentItems ?? []);
  }

  useEffect(() => {
    load().catch((cause) => setLoadError(cause instanceof Error ? cause.message : "加载发布追踪失败"));
  }, []);

  async function run(key: string, action: () => Promise<unknown>, success: string | ((result: unknown) => { title: string; status: "success" | "info" })) {
    setBusy(key);
    try {
      const result = await action();
      await load();
      showToast(typeof success === "string" ? { title: success, status: "success" } : success(result));
    } catch (cause) {
      showToast({ title: "操作失败", description: cause instanceof Error ? cause.message : "请稍后重试", status: "error" });
    } finally {
      setBusy(null);
    }
  }

  if (!drafts) {
    return (
      <p className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-5 py-4 text-sm text-[var(--muted-foreground)]">
        {loadError || "正在加载发布追踪…"}
      </p>
    );
  }

  const groups = groupTrackedDrafts(drafts);
  const taken = new Set(drafts.map((draft) => draft.sourceItemId).filter(Boolean));
  const candidates = (draft: TrackedDraft) =>
    notes
      .filter((note) => !taken.has(note.id) && new Date(note.publishedAt).getTime() >= new Date(draft.exportedAt ?? draft.updatedAt).getTime() - 24 * 60 * 60 * 1000)
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">发布追踪</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            内容工坊导出或复制文案的草稿会记录在这里。导入笔记列表后按标题自动关联发布的笔记，表现数据会作为参考回到内容生产中。
          </p>
        </div>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void run("match", matchTrackedDrafts, (result) => {
            const { linked, suggested } = result as { linked: number; suggested: number };
            return linked || suggested
              ? { title: `新关联 ${linked} 篇，待确认 ${suggested} 篇`, status: "success" }
              : { title: "没有找到新的对应笔记，可以先导入或同步最新的笔记列表", status: "info" };
          })}
          className={buttonClass}
        >
          <RefreshCw className={`size-3.5 ${busy === "match" ? "animate-spin" : ""}`} />
          重新匹配
        </button>
      </div>

      {drafts.length === 0 && (
        <p className="rounded-2xl border border-dashed border-[var(--border-strong)] px-5 py-10 text-center text-sm text-[var(--muted-foreground)]">
          还没有记录。在<Link href="/studio" className="underline">内容工坊</Link>导出发布包或复制文案时会自动记录。
        </p>
      )}

      {groups.suggested.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-[var(--text-secondary)]">待确认（{groups.suggested.length}）</h2>
          {groups.suggested.map((draft) => (
            <article key={draft.id} className="rounded-2xl border border-[var(--status-warn-border)] bg-[var(--card)] p-4">
              <p className="text-sm text-[var(--text-secondary)]">草稿《{draft.title}》可能发布成了：</p>
              <p className="mt-1 text-base font-medium">
                {draft.note ? `《${draft.note.title}》· ${date(draft.note.publishedAt)} 发布` : "这篇笔记已不在最新的笔记列表中"}
                {draft.linkScore !== null && <span className="ml-2 text-xs font-normal text-[var(--text-faint)]">标题相似度 {Math.round(draft.linkScore * 100)}%</span>}
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={busy !== null || !draft.sourceItemId} onClick={() => void run(draft.id, () => linkTrackedDraft(draft.id, draft.sourceItemId!), "已确认关联")} className={buttonClass}>
                  <Check className="size-3.5" />是这篇
                </button>
                <button type="button" disabled={busy !== null} onClick={() => void run(draft.id, () => rejectTrackedDraft(draft.id), "已否决，之后不再建议这篇笔记")} className={buttonClass}>
                  <X className="size-3.5" />不是
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {groups.linked.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-[var(--text-secondary)]">已发布（{groups.linked.length}）</h2>
          {groups.linked.map((draft) => (
            <article key={draft.id} className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-base font-medium">{draft.note?.title ?? draft.title}</p>
                  <p className="mt-0.5 text-xs text-[var(--text-faint)]">
                    {traits(draft)} · {draft.linkMethod === "exact" ? "标题一致，自动关联" : draft.linkMethod === "similar" ? "标题相似，已确认" : "手动关联"}
                  </p>
                </div>
                <button type="button" disabled={busy !== null} onClick={() => void run(draft.id, () => unlinkTrackedDraft(draft.id), "已取消关联")} className={buttonClass}>
                  <Unlink className="size-3.5" />取消关联
                </button>
              </div>
              {draft.note ? (
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                  <div><dt className="text-xs text-[var(--text-faint)]">发布</dt><dd className="tabular-nums">{draft.note.ageDays} 天</dd></div>
                  <div><dt className="text-xs text-[var(--text-faint)]">观看</dt><dd className="tabular-nums">{draft.note.views} <span className="text-xs text-[var(--text-secondary)]">{formatPercentile(draft.note.viewsPercentile)}</span></dd></div>
                  <div><dt className="text-xs text-[var(--text-faint)]">互动率</dt><dd className="tabular-nums">{draft.note.engagementRate === null ? "-" : `${draft.note.engagementRate.toFixed(1)}%`} <span className="text-xs text-[var(--text-secondary)]">{formatPercentile(draft.note.engagementPercentile)}</span></dd></div>
                  <div><dt className="text-xs text-[var(--text-faint)]">收藏</dt><dd className="tabular-nums">{draft.note.favorites}</dd></div>
                  <div><dt className="text-xs text-[var(--text-faint)]">涨粉</dt><dd className="tabular-nums">{draft.note.followersGained}</dd></div>
                </dl>
              ) : (
                <p className="mt-3 text-xs text-[var(--text-faint)]">这篇笔记不在最新的笔记列表中，同步笔记列表后会显示数据。</p>
              )}
            </article>
          ))}
        </section>
      )}

      {groups.pending.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-[var(--text-secondary)]">待发布（{groups.pending.length}）</h2>
          {groups.pending.map((draft) => {
            const options = candidates(draft);
            return (
              <article key={draft.id} className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-base font-medium">{draft.title}</p>
                  <Link href={`/studio?draft=${draft.id}`} className={buttonClass}>继续编辑</Link>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-faint)]">{traits(draft)} · {date(draft.exportedAt ?? draft.updatedAt)} 导出 · 还没有找到标题对应的笔记</p>
                {options.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`为草稿「${draft.title}」选择对应笔记`}
                      value={manual[draft.id] ?? ""}
                      onChange={(event) => setManual({ ...manual, [draft.id]: event.target.value })}
                      className="h-8 min-w-0 max-w-full flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-2 text-xs"
                    >
                      <option value="">发布时改了标题？手动选择对应笔记</option>
                      {options.map((note) => <option key={note.id} value={note.id}>{date(note.publishedAt)} · {note.title}</option>)}
                    </select>
                    <button type="button" disabled={busy !== null || !manual[draft.id]} onClick={() => void run(draft.id, () => linkTrackedDraft(draft.id, manual[draft.id]), "已手动关联")} className={buttonClass}>
                      <Link2 className="size-3.5" />关联
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
