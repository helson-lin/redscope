"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, PenLine, Plus, Trash2 } from "lucide-react";
import {
  topicStatusLabels,
  topicStatusSchema,
  type Topic,
  type TopicStatus,
} from "@redscope/contracts";
import { useDashboard } from "@/lib/dashboard/dashboard-context";
import {
  deleteTopic,
  fetchAccountProfile,
  fetchTopics,
  updateTopic,
} from "@/lib/import-api";
import { filterTopics, topicScoreTier, type TopicScoreTier } from "@/lib/topics";
import { KanbanBoard, type KanbanColumn } from "@/components/dashboard/kanban-board";
import { TopicCreateDialog } from "@/components/dashboard/topic-create-dialog";

const inputClass =
  "rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--brand-accent)]/50 focus:ring-2 focus:ring-[var(--brand-accent)]/15";

const scoreTierClass: Record<TopicScoreTier, string> = {
  high: "bg-[var(--status-good-tint)] text-[var(--status-good-text)]",
  medium: "bg-[var(--status-warn-tint)] text-[var(--status-warn-text)]",
  low: "bg-[var(--surface-inset)] text-[var(--text-secondary)]",
};

const scoreTierLabel: Record<TopicScoreTier, string> = { high: "高分", medium: "中等", low: "偏低" };

const columnEmpty: Record<TopicStatus, string> = {
  idea: "新想法、选题池和 AI 诊断的建议会出现在这里",
  planned: "把要写的选题拖到这里排期",
  drafting: "在内容工坊开始创作的选题",
  published: "发布追踪关联到笔记后自动移到这里",
  dropped: "不做的选题",
};

/**
 * 选题看板的列：按状态顺序排列；showDropped 为 false 时不显示「已放弃」列。
 * @param showDropped 是否显示「已放弃」列。
 * @returns 看板列定义。
 */
export function topicColumns(showDropped: boolean): KanbanColumn<TopicStatus>[] {
  return topicStatusSchema.options
    .filter((status) => showDropped || status !== "dropped")
    .map((status) => ({ key: status, label: topicStatusLabels[status], empty: columnEmpty[status] }));
}

/**
 * 选题库页面：按状态分列的看板（想法 / 已排期 / 创作中 / 已发布，可选显示已放弃），卡片可以拖到其他列改状态，
 * 也可以用卡片上的状态下拉框修改（触屏设备）。支持按内容支柱筛选、通过「添加选题」弹窗新建、删除选题，并跳转到内容工坊开始创作。
 * 数据加载失败时显示错误文本；写操作的结果通过 dashboard toast 反馈，失败时回滚。
 */
export function TopicBoard() {
  const { showToast } = useDashboard();
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [pillars, setPillars] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const [pillar, setPillar] = useState<string | null>(null);
  const [showDropped, setShowDropped] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const closeDialog = useCallback(() => setDialogOpen(false), []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchTopics(), fetchAccountProfile().catch(() => null)])
      .then(([list, profile]) => {
        if (cancelled) return;
        setTopics(list);
        setPillars(profile?.contentPillars ?? []);
      })
      .catch((cause) => {
        if (!cancelled) setLoadError(cause instanceof Error ? cause.message : "加载选题失败");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function fail(title: string, cause: unknown) {
    showToast({ title, description: cause instanceof Error ? cause.message : "请稍后重试", status: "error" });
  }

  function onCreated(topic: Topic, created: boolean) {
    // 新建的选题在「想法」列；当前支柱筛选看不到它时清除筛选，避免加完找不到
    if (created) {
      setTopics((current) => (current ? [topic, ...current] : current));
      setPillar((current) => (filterTopics([topic], { status: "all", pillar: current }).length ? current : null));
    }
    showToast({ title: created ? "已加入选题库" : "选题已存在", status: created ? "success" : "info" });
  }

  async function patch(topic: Topic, update: Partial<Pick<Topic, "status" | "pillar">>) {
    if (!topics) return;
    const previous = topics;
    setTopics(topics.map((item) => (item.id === topic.id ? { ...item, ...update } : item)));
    if (update.status === "dropped") setShowDropped(true);
    try {
      const saved = await updateTopic(topic.id, update);
      setTopics((current) => current?.map((item) => (item.id === saved.id ? saved : item)) ?? null);
    } catch (cause) {
      setTopics(previous);
      fail("选题更新失败", cause);
    }
  }

  async function remove(topic: Topic) {
    if (!topics || !window.confirm(`删除选题「${topic.title}」？此操作无法撤销。`)) return;
    const previous = topics;
    setTopics(topics.filter((item) => item.id !== topic.id));
    try {
      await deleteTopic(topic.id);
    } catch (cause) {
      setTopics(previous);
      fail("删除失败", cause);
    }
  }

  if (!topics) {
    return (
      <p className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-5 py-4 text-sm text-[var(--muted-foreground)]">
        {loadError || "正在加载选题…"}
      </p>
    );
  }

  const visible = filterTopics(topics, { status: "all", pillar });
  const droppedCount = topics.filter((topic) => topic.status === "dropped").length;

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">选题库</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            收集选题池、AI 诊断给出的选题建议和你自己的想法；把卡片拖到其他列推进状态，在内容工坊里直接按选题创作。
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {pillars.length > 0 && (
            <select
              value={pillar ?? "__all"}
              onChange={(event) => setPillar(event.target.value === "__all" ? null : event.target.value)}
              aria-label="按内容支柱筛选"
              className={`${inputClass} h-9`}
            >
              <option value="__all">全部支柱</option>
              {pillars.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
              <option value="">未归类</option>
            </select>
          )}
          <label className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-xs text-[var(--text-secondary)]">
            <input type="checkbox" checked={showDropped} onChange={(event) => setShowDropped(event.target.checked)} className="size-3.5 accent-[var(--primary)]" />
            显示已放弃{droppedCount ? ` ${droppedCount}` : ""}
          </label>
          <button
            type="button"
            onClick={() => setDialogOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 text-sm text-white"
          >
            <Plus className="size-3.5" />
            添加选题
          </button>
        </div>
      </div>

      {topics.length === 0 && (
        <p className="rounded-2xl border border-dashed border-[var(--border-strong)] px-5 py-4 text-sm text-[var(--muted-foreground)]">
          选题库还是空的。点击「添加选题」新建，在「选题池」里让 AI 挑选题，或在「笔记分析」的 AI 诊断里把选题建议加入选题库。
        </p>
      )}

      <KanbanBoard
        ariaLabel="选题看板"
        columns={topicColumns(showDropped)}
        items={visible}
        columnOf={(topic) => topic.status}
        getId={(topic) => topic.id}
        onMove={(topic, status) => void patch(topic, { status })}
        renderCard={(topic) => (
          <TopicCard
            topic={topic}
            pillars={pillars}
            onStatus={(status) => void patch(topic, { status })}
            onPillar={(next) => void patch(topic, { pillar: next })}
            onDelete={() => void remove(topic)}
          />
        )}
      />
      <TopicCreateDialog open={dialogOpen} pillars={pillars} onClose={closeDialog} onCreated={onCreated} />
    </div>
  );
}

/**
 * 选题来源的展示文字。
 * @param topic 选题。
 * @returns 例如「来自《笔记》的 AI 诊断」「来自选题池」「手动添加」。
 */
export function topicSourceLabel(topic: Pick<Topic, "source" | "sourceItemTitle">): string {
  switch (topic.source) {
    case "diagnosis": return `来自《${topic.sourceItemTitle ?? "笔记"}》的 AI 诊断`;
    case "chat": return "来自 AI 助手";
    case "feed": return "来自选题池";
    case "manual": return "手动添加";
  }
}

/**
 * 看板上的选题卡片：标题（选题池选题带 AI 评分）、来源、切入角度、可展开的理由、需核实提示、原文链接，
 * 以及支柱与状态下拉框、删除和「开始创作」。
 * @param props.topic 选题。
 * @param props.pillars 账号画像的内容支柱。
 * @param props.onStatus 修改状态。
 * @param props.onPillar 修改内容支柱。
 * @param props.onDelete 删除选题。
 */
export function TopicCard({
  topic,
  pillars,
  onStatus,
  onPillar,
  onDelete,
}: {
  topic: Topic;
  pillars: string[];
  onStatus: (status: TopicStatus) => void;
  onPillar: (pillar: string | null) => void;
  onDelete: () => void;
}) {
  // 支柱被从账号画像里删掉后，仍然展示旧值，避免下拉框静默变成「未归类」
  const pillarOptions = topic.pillar && !pillars.includes(topic.pillar) ? [...pillars, topic.pillar] : pillars;
  const finished = topic.status === "published" || topic.status === "dropped";

  return (
    <article className="space-y-2">
      <div>
        <p className={`text-sm font-medium leading-5 ${topic.status === "dropped" ? "text-[var(--muted-foreground)] line-through" : "text-[var(--foreground)]"}`}>
          {topic.score !== null && (
            <span
              title={`选题池 AI 评分（满分 100，${scoreTierLabel[topicScoreTier(topic.score)]}）`}
              className={`mr-1.5 inline-block whitespace-nowrap rounded-md px-1.5 align-[1px] text-xs font-semibold tabular-nums ${scoreTierClass[topicScoreTier(topic.score)]}`}
            >
              {topic.score} 分
            </span>
          )}
          {topic.title}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-faint)]">
          {topicSourceLabel(topic)} · {new Date(topic.createdAt).toLocaleDateString("zh-CN")}
        </p>
      </div>

      {topic.angle && <p className="line-clamp-3 text-xs leading-5 text-[var(--text-body)]">切入角度：{topic.angle}</p>}
      {topic.rationale && (
        <details>
          <summary className="cursor-pointer text-xs text-[var(--text-secondary)]">为什么值得做</summary>
          <p className="mt-1 whitespace-pre-line text-xs leading-5 text-[var(--text-secondary)]">{topic.rationale}</p>
        </details>
      )}
      {topic.note && topic.source === "feed" && <p className="text-xs leading-5 text-[var(--status-warn-text)]">{topic.note}</p>}
      {topic.sourceLinks.length > 0 && (
        <ul className="space-y-0.5">
          {topic.sourceLinks.map((link) => (
            <li key={link.url} className="min-w-0">
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                draggable={false}
                className="flex max-w-full items-center gap-1 text-xs text-[var(--text-secondary)] hover:underline"
              >
                <ExternalLink className="size-3 shrink-0" />
                <span className="truncate">{link.title}</span>
              </a>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <select
          value={topic.status}
          onChange={(event) => onStatus(event.target.value as TopicStatus)}
          aria-label={`选题「${topic.title}」的状态`}
          className={`${inputClass} h-7 px-2 text-xs`}
        >
          {topicStatusSchema.options.map((status) => (
            <option key={status} value={status}>{topicStatusLabels[status]}</option>
          ))}
        </select>
        {(pillarOptions.length > 0 || topic.pillar) && (
          <select
            value={topic.pillar ?? ""}
            onChange={(event) => onPillar(event.target.value || null)}
            aria-label={`选题「${topic.title}」的内容支柱`}
            className={`${inputClass} h-7 max-w-28 px-2 text-xs`}
          >
            <option value="">未归类</option>
            {pillarOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={onDelete}
          aria-label={`删除选题「${topic.title}」`}
          className="rounded-lg p-1.5 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--status-critical-text)]"
        >
          <Trash2 className="size-3.5" />
        </button>
        {!finished && (
          <Link
            href={`/studio?topic=${topic.id}`}
            draggable={false}
            className="flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            <PenLine className="size-3" />
            开始创作
          </Link>
        )}
      </div>
    </article>
  );
}
