"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PenLine, Plus, Trash2 } from "lucide-react";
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
import { countTopicsByStatus, filterTopics, type TopicFilter } from "@/lib/topics";
import { TopicCreateDialog } from "@/components/dashboard/topic-create-dialog";

const inputClass =
  "w-full rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--brand-accent)]/50 focus:ring-2 focus:ring-[var(--brand-accent)]/15";

const statusTabs: Array<{ key: TopicFilter["status"]; label: string }> = [
  { key: "active", label: "进行中" },
  ...topicStatusSchema.options.map((status) => ({ key: status, label: topicStatusLabels[status] })),
  { key: "all", label: "全部" },
];

/**
 * 选题库页面：列出、筛选选题，通过「添加选题」弹窗新建，修改状态与支柱，删除选题，并跳转到内容工坊开始创作。
 * 数据加载失败时显示错误文本；写操作的结果通过 dashboard toast 反馈，失败时回滚。
 */
export function TopicBoard() {
  const { showToast } = useDashboard();
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [pillars, setPillars] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState<TopicFilter>({ status: "active", pillar: null });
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
    // 新建的选题是「想法」状态；当前筛选看不到它时切回「进行中」，避免加完找不到
    if (created) {
      setTopics((current) => (current ? [topic, ...current] : current));
      setFilter((current) => (filterTopics([topic], current).length ? current : { status: "active", pillar: null }));
    }
    showToast({ title: created ? "已加入选题库" : "选题已存在", status: created ? "success" : "info" });
  }

  async function patch(topic: Topic, update: Partial<Pick<Topic, "status" | "pillar">>) {
    if (!topics) return;
    const previous = topics;
    setTopics(topics.map((item) => (item.id === topic.id ? { ...item, ...update } : item)));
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

  const counts = countTopicsByStatus(topics);
  const visible = filterTopics(topics, filter);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">选题库</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            收集 AI 诊断给出的选题建议和你自己的想法，按状态推进，在内容工坊里直接按选题创作。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-2 text-sm text-white"
        >
          <Plus className="size-3.5" />
          添加选题
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="按状态筛选" className="flex flex-wrap gap-1.5">
          {statusTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filter.status === tab.key}
              onClick={() => setFilter({ ...filter, status: tab.key })}
              className={`rounded-full px-3 py-1 text-xs transition-colors ${
                filter.status === tab.key
                  ? "bg-[var(--primary)] text-white"
                  : "bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              }`}
            >
              {tab.label} <span className="tabular-nums opacity-70">{counts[tab.key]}</span>
            </button>
          ))}
        </div>
        {pillars.length > 0 && (
          <select
            value={filter.pillar ?? "__all"}
            onChange={(event) =>
              setFilter({ ...filter, pillar: event.target.value === "__all" ? null : event.target.value })
            }
            aria-label="按内容支柱筛选"
            className={`${inputClass} h-8 w-auto`}
          >
            <option value="__all">全部支柱</option>
            {pillars.map((pillar) => (
              <option key={pillar} value={pillar}>{pillar}</option>
            ))}
            <option value="">未归类</option>
          </select>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[var(--border-strong)] px-5 py-10 text-center text-sm text-[var(--muted-foreground)]">
          {topics.length
            ? "当前筛选下没有选题。"
            : "选题库还是空的。点击「添加选题」新建，或在「笔记分析」的 AI 诊断里把选题建议加入选题库。"}
        </p>
      ) : (
        <ul className="space-y-3">
          {visible.map((topic) => (
            <TopicCard
              key={topic.id}
              topic={topic}
              pillars={pillars}
              onStatus={(status) => void patch(topic, { status })}
              onPillar={(pillar) => void patch(topic, { pillar })}
              onDelete={() => void remove(topic)}
            />
          ))}
        </ul>
      )}
      <TopicCreateDialog open={dialogOpen} pillars={pillars} onClose={closeDialog} onCreated={onCreated} />
    </div>
  );
}

function TopicCard({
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
    <li className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className={`text-base font-medium ${topic.status === "dropped" ? "text-[var(--muted-foreground)] line-through" : "text-[var(--foreground)]"}`}>
            {topic.title}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-faint)]">
            {topic.source === "diagnosis"
              ? `来自《${topic.sourceItemTitle ?? "笔记"}》的 AI 诊断`
              : topic.source === "chat"
                ? "来自 AI 助手"
                : "手动添加"}
            {" · "}
            {new Date(topic.createdAt).toLocaleDateString("zh-CN")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {(pillarOptions.length > 0 || topic.pillar) && (
            <select
              value={topic.pillar ?? ""}
              onChange={(event) => onPillar(event.target.value || null)}
              aria-label={`选题「${topic.title}」的内容支柱`}
              className={`${inputClass} h-8 w-auto text-xs`}
            >
              <option value="">未归类</option>
              {pillarOptions.map((pillar) => (
                <option key={pillar} value={pillar}>{pillar}</option>
              ))}
            </select>
          )}
          <select
            value={topic.status}
            onChange={(event) => onStatus(event.target.value as TopicStatus)}
            aria-label={`选题「${topic.title}」的状态`}
            className={`${inputClass} h-8 w-auto text-xs`}
          >
            {topicStatusSchema.options.map((status) => (
              <option key={status} value={status}>{topicStatusLabels[status]}</option>
            ))}
          </select>
        </div>
      </div>

      {topic.angle && <p className="mt-2 text-sm leading-6 text-[var(--text-body)]">切入角度：{topic.angle}</p>}
      {topic.rationale && (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-xs text-[var(--text-secondary)]">为什么值得做</summary>
          <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">{topic.rationale}</p>
        </details>
      )}

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onDelete}
          aria-label={`删除选题「${topic.title}」`}
          className="rounded-lg p-2 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--status-critical-text)]"
        >
          <Trash2 className="size-3.5" />
        </button>
        {!finished && (
          <Link
            href={`/studio?topic=${topic.id}`}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-1.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            <PenLine className="size-3.5" />
            开始创作
          </Link>
        )}
      </div>
    </li>
  );
}
