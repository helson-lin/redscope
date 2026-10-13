import { useEffect, useState } from "react";
import type { ContentItemGrowth } from "@redscope/contracts";
import { motion } from "motion/react";
import {
  Clock3,
  Eye,
  FileText,
  ImagePlus,
  MousePointerClick,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  TrendingUp,
  UploadCloud,
  UserPlus,
} from "lucide-react";
import { EmptyDashboard } from "@/components/dashboard/empty-dashboard";
import { ContentItemDialog } from "@/components/dashboard/content-item-dialog";
import { ContentDiagnosisDialog } from "@/components/dashboard/content-diagnosis-dialog";
import { Loader } from "@/components/motion/loader";
import {
  formatDate,
  type ContentItem,
  type XhsImportResult,
} from "@/lib/xhs-import";
import {
  analyzeContentItem,
  contentCoverUrl,
  fetchContentGrowth,
  fetchContentItem,
} from "@/lib/import-api";
import { metric, percent, ratePercent } from "@/lib/dashboard/format";
import {
  buildContentRow,
  compareContentRows,
  contentRates,
  contentSortAverage,
  contentSortOptions,
  contentSortValue,
  contentViewOptions,
  formatContentAverage,
  interactionsOf,
  type ContentRow,
  type ContentSortKey,
  type ContentView,
} from "@/lib/dashboard/content-sort";

export function ContentOverview({
  data,
  onImport,
  onContentUpdated,
}: {
  data: XhsImportResult | null;
  onImport: () => void;
  onContentUpdated: (item: ContentItem) => void;
}) {
  const [sortKey, setSortKey] = useState<ContentSortKey>("views");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [diagnosisItemId, setDiagnosisItemId] = useState<string | null>(null);
  const [triggeringId, setTriggeringId] = useState<string | null>(null);
  const [view, setView] = useState<ContentView>("current");
  const [growth, setGrowth] = useState<{
    importId: string;
    items: Map<string, ContentItemGrowth>;
  } | null>(null);
  const [growthError, setGrowthError] = useState("");

  const importId = data?.id;
  const queuedIds = data
    ? data.contentItems
        .filter((item) => item.agentStatus === "queued")
        .map((item) => item.id)
    : [];
  const queuedKey = queuedIds.join(",");

  useEffect(() => {
    if (!importId || !queuedKey) return;
    const ids = queuedKey.split(",");
    const timer = setInterval(() => {
      for (const id of ids) {
        fetchContentItem(importId, id)
          .then((latest) => {
            if (latest.agentStatus !== "queued") onContentUpdated(latest);
          })
          .catch(() => undefined);
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [importId, queuedKey, onContentUpdated]);

  useEffect(() => {
    if (!importId) return;
    let cancelled = false;
    setGrowthError("");
    fetchContentGrowth(importId)
      .then((list) => {
        if (!cancelled)
          setGrowth({
            importId,
            items: new Map(list.map((entry) => [entry.id, entry])),
          });
      })
      .catch((cause: unknown) => {
        if (!cancelled)
          setGrowthError(
            cause instanceof Error ? cause.message : "阶段数据加载失败",
          );
      });
    return () => {
      cancelled = true;
    };
  }, [importId]);

  if (!data || !data.contentItems.length)
    return <EmptyDashboard onImport={onImport} />;

  const triggerAnalysis = async (item: ContentItem) => {
    setTriggeringId(item.id);
    try {
      onContentUpdated(await analyzeContentItem(data.id, item.id));
    } finally {
      setTriggeringId(null);
    }
  };

  const growthItems = growth?.importId === data.id ? growth.items : null;
  const activeView: ContentView = growthItems ? view : "current";
  const rows = data.contentItems.map((item) =>
    buildContentRow(item, growthItems?.get(item.id), activeView),
  );
  const sortedRows = [...rows].sort((a, b) =>
    compareContentRows(a, b, sortKey),
  );
  const editingItem = editingItemId
    ? (data.contentItems.find((item) => item.id === editingItemId) ?? null)
    : null;
  const diagnosisItem = diagnosisItemId
    ? (data.contentItems.find((item) => item.id === diagnosisItemId) ?? null)
    : null;
  const selectedSort = contentSortOptions.find(
    (option) => option.key === sortKey,
  )!;
  const average = contentSortAverage(rows, sortKey);
  const measuredCount = rows.filter((row) => row.values).length;
  const selectedView = contentViewOptions.find(
    (option) => option.key === activeView,
  )!;
  const totals = data.contentItems.reduce(
    (result, item) => ({
      impressions: result.impressions + item.impressions,
      views: result.views + item.views,
      interactions:
        result.interactions +
        item.likes +
        item.comments +
        item.favorites +
        item.shares,
      followers: result.followers + item.followersGained,
      weightedClicks:
        result.weightedClicks + item.impressions * item.coverClickRate,
    }),
    {
      impressions: 0,
      views: 0,
      interactions: 0,
      followers: 0,
      weightedClicks: 0,
    },
  );
  const weightedClickRate = totals.impressions
    ? totals.weightedClicks / totals.impressions
    : 0;
  const averageWatchSeconds =
    data.contentItems.reduce((sum, item) => sum + item.averageWatchSeconds, 0) /
    data.contentItems.length;

  const publishHourBuckets = [
    { label: "0–6 时", from: 0, to: 6 },
    { label: "6–12 时", from: 6, to: 12 },
    { label: "12–18 时", from: 12, to: 18 },
    { label: "18–24 时", from: 18, to: 24 },
  ].map((range) => {
    const bucketItems = data.contentItems.filter((item) => {
      const hour = new Date(item.publishedAt).getHours();
      return hour >= range.from && hour < range.to;
    });
    const count = bucketItems.length;
    return {
      ...range,
      count,
      avgViews: count
        ? bucketItems.reduce((sum, item) => sum + item.views, 0) / count
        : undefined,
      avgFollowers: count
        ? bucketItems.reduce((sum, item) => sum + item.followersGained, 0) /
          count
        : undefined,
    };
  });

  const tagGroups = Object.entries(
    data.contentItems.reduce<Record<string, ContentItem[]>>((groups, item) => {
      for (const tag of item.tags) {
        groups[tag] = groups[tag] ?? [];
        groups[tag].push(item);
      }
      return groups;
    }, {}),
  )
    .map(([tag, tagItems]) => ({
      tag,
      count: tagItems.length,
      avgViews:
        tagItems.reduce((sum, item) => sum + item.views, 0) / tagItems.length,
      avgFollowers:
        tagItems.reduce((sum, item) => sum + item.followersGained, 0) /
        tagItems.length,
    }))
    .sort((a, b) => b.count - a.count);

  const cards = [
    {
      label: "内容数",
      value: metric(data.contentItems.length),
      icon: FileText,
    },
    { label: "总曝光", value: metric(totals.impressions), icon: TrendingUp },
    { label: "总观看", value: metric(totals.views), icon: Play },
    { label: "累计涨粉", value: metric(totals.followers), icon: UserPlus },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full"
    >
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">
            笔记分析
          </h1>
          <p className="mt-1.5 text-sm text-[var(--muted-foreground)]">
            {data.dateRange
              ? `${formatDate(data.dateRange.start)} – ${formatDate(data.dateRange.end)}`
              : "当前内容数据"}{" "}
            · 按{selectedSort.label}
            {sortKey === "publishedAt" ? "从新到旧" : "从高到低"}
          </p>
        </div>
        <button
          onClick={onImport}
          className="flex items-center gap-2 self-start rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
        >
          <UploadCloud className="size-3.5" />
          导入内容数据
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"
          >
            <div className="flex items-center justify-between text-[var(--text-faint)]">
              <span className="text-sm">{label}</span>
              <Icon className="size-3.5" />
            </div>
            <p className="mt-5 text-[1.625rem] font-semibold tracking-[-0.03em] text-[var(--foreground)]">
              {value}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-4 space-y-4">
        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
          <div className="border-b border-[var(--border-faint)] px-4 py-3">
            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-medium">笔记表现</h2>
                  <span className="text-xs text-[var(--text-faint)]">
                    {activeView === "current"
                      ? `${data.contentItems.length} 条`
                      : `${measuredCount} / ${data.contentItems.length} 条有数据`}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-faint)]">
                  {average === null
                    ? sortKey === "publishedAt"
                      ? "按发布时间排序，时间维度不进行均值标记"
                      : "暂无可比较的数据"
                    : `${selectedSort.label}均值 ${formatContentAverage(sortKey, average)}，淡红底表示低于均值`}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-faint)]">
                  {activeView === "current"
                    ? "转粉率、收藏率、互动率均以观看为分母；长尾增长为发布满 30 天后新增的观看"
                    : `数值为发布第 ${activeView} 天的累计值${activeView === 7 ? "" : `，小字为较发布 ${activeView === 14 ? 7 : 14} 天的增量`}；≈ 表示由前后两次同步估算`}
                </p>
              </div>
              <div className="flex flex-col items-start gap-2 lg:items-end">
                <div
                  className="flex flex-wrap items-center gap-1"
                  role="group"
                  aria-label="数据口径"
                >
                  <span className="mr-1 text-xs text-[var(--text-faint)]">口径</span>
                  {contentViewOptions.map((option) => {
                    const disabled = option.key !== "current" && !growthItems;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        aria-pressed={activeView === option.key}
                        disabled={disabled}
                        title={
                          disabled ? growthError || "阶段数据加载中" : undefined
                        }
                        onClick={() => setView(option.key)}
                        className={`rounded-md px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25 disabled:cursor-not-allowed disabled:opacity-45 ${activeView === option.key ? "bg-[var(--primary)] font-medium text-white" : "text-[var(--muted-foreground)] hover:bg-[var(--surface-inset)]"}`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                <div
                  className="flex flex-wrap items-center gap-1 lg:justify-end"
                  role="group"
                  aria-label="笔记排序方式"
                >
                  <span className="mr-1 text-xs text-[var(--text-faint)]">排序</span>
                  {contentSortOptions.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      aria-pressed={sortKey === option.key}
                      onClick={() => setSortKey(option.key)}
                      className={`rounded-md px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25 ${sortKey === option.key ? "bg-[var(--primary)] font-medium text-white" : "text-[var(--muted-foreground)] hover:bg-[var(--surface-inset)]"}`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                {growthError && (
                  <p role="alert" className="text-xs text-[var(--brand-accent-strong)]">
                    阶段数据加载失败：{growthError}
                  </p>
                )}
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-xs">
              <caption className="sr-only">
                笔记表现，{selectedView.label}口径
              </caption>
              <thead className="bg-[var(--surface-subtle)] text-[var(--text-faint)]">
                <tr>
                  <th scope="col" className="w-10 px-4 py-2.5 font-medium">
                    #
                  </th>
                  <th scope="col" className="w-16 px-2 py-2.5 font-medium">
                    封面
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    内容
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    曝光
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    观看
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    点击率
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    互动
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    涨粉
                  </th>
                  <th
                    scope="col"
                    className="border-l border-[var(--surface-inset)] px-3 py-2.5 text-right font-medium"
                  >
                    转粉率
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    收藏率
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    互动率
                  </th>
                  <th
                    scope="col"
                    className="border-l border-[var(--surface-inset)] px-3 py-2.5 text-right font-medium"
                  >
                    长尾增长
                  </th>
                  <th
                    scope="col"
                    className="w-24 px-4 py-2.5 text-right font-medium"
                  >
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.map((row, index) => {
                  const { item } = row;
                  const sortValue = contentSortValue(row, sortKey);
                  const belowAverage =
                    average !== null &&
                    sortValue !== undefined &&
                    sortValue < average;
                  const editing = editingItemId === item.id;
                  return (
                    <tr
                      key={item.id}
                      className={`border-t border-[var(--surface-inset)] text-[var(--text-body)] transition-colors ${editing ? "bg-[var(--surface-subtle)]" : belowAverage ? "bg-[var(--brand-accent-tint)] hover:bg-[var(--brand-accent-tint)]" : "hover:bg-[var(--surface-subtle)]"}`}
                    >
                      <td className="px-4 py-2.5 text-[var(--text-faint)]">
                        {index + 1}
                      </td>
                      <td className="px-2 py-2">
                        <span className="flex h-12 w-9 items-center justify-center overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface-inset)] text-[var(--text-faint)]">
                          {item.cover ? (
                            <img
                              src={contentCoverUrl(data.id, item)}
                              alt={`${item.title}封面`}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <ImagePlus className="size-3.5" aria-hidden />
                          )}
                        </span>
                      </td>
                      <td className="max-w-[360px] px-3 py-2.5">
                        <p className="truncate text-sm font-medium text-[var(--foreground)]">
                          {item.title}
                        </p>
                        <p className="mt-1 text-xs text-[var(--text-faint)]">
                          {item.contentType} ·{" "}
                          {new Date(item.publishedAt).toLocaleString("zh-CN", {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                          })}
                        </p>
                        {item.tags.length > 0 && (
                          <p className="mt-1 flex flex-wrap gap-1">
                            {item.tags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-[var(--surface-inset)] px-1.5 py-0.5 text-xs text-[var(--muted-foreground)]"
                              >
                                {tag}
                              </span>
                            ))}
                          </p>
                        )}
                      </td>
                      <ContentMetricCells
                        row={row}
                        view={activeView}
                        sortKey={sortKey}
                      />
                      <LongTailCell row={row} />
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {item.agentStatus === "queued" ? (
                            <button
                              type="button"
                              aria-label={`${item.title}诊断中`}
                              disabled
                              className="rounded-md p-1.5 text-[var(--text-faint)]"
                            >
                              <Loader
                                variant="spinner"
                                size={14}
                                label="诊断中"
                              />
                            </button>
                          ) : item.agentStatus === "completed" ? (
                            <button
                              type="button"
                              aria-label={`查看${item.title}的诊断结果，已诊断`}
                              aria-haspopup="dialog"
                              onClick={() => setDiagnosisItemId(item.id)}
                              className="rounded-md bg-[var(--surface-inset)] p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25"
                            >
                              <Sparkles className="size-3.5" />
                            </button>
                          ) : item.agentStatus === "failed" ? (
                            <button
                              type="button"
                              aria-label={`重试${item.title}的诊断，上次诊断失败`}
                              disabled={triggeringId === item.id}
                              onClick={() => void triggerAnalysis(item)}
                              className="rounded-md p-1.5 text-[var(--brand-accent-strong)] transition-colors hover:bg-[var(--brand-accent-tint)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25 disabled:opacity-50"
                            >
                              {triggeringId === item.id ? (
                                <Loader
                                  variant="spinner"
                                  size={14}
                                  label="发起中"
                                />
                              ) : (
                                <RotateCcw className="size-3.5" />
                              )}
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-label={`对${item.title}发起诊断`}
                              disabled={triggeringId === item.id}
                              onClick={() => void triggerAnalysis(item)}
                              className="rounded-md p-1.5 text-[var(--text-faint)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25 disabled:opacity-50"
                            >
                              {triggeringId === item.id ? (
                                <Loader
                                  variant="spinner"
                                  size={14}
                                  label="发起中"
                                />
                              ) : (
                                <Sparkles className="size-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`编辑${item.title}`}
                            aria-haspopup="dialog"
                            aria-expanded={editing}
                            onClick={() =>
                              setEditingItemId(editing ? null : item.id)
                            }
                            className={`rounded-md p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25 ${editing ? "bg-[var(--primary)] text-white" : "text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)]"}`}
                          >
                            <Pencil className="size-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
          <div className="border-b border-[var(--border-faint)] px-4 py-3">
            <h2 className="text-base font-medium">整体效率</h2>
            <p className="mt-1 text-xs text-[var(--text-faint)]">基于当前全部笔记汇总</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4">
            {[
              {
                label: "加权封面点击率",
                value: percent(weightedClickRate),
                icon: MousePointerClick,
              },
              {
                label: "平均观看时长",
                value: `${metric(averageWatchSeconds, { maximumFractionDigits: 1 })} 秒`,
                icon: Clock3,
              },
              {
                label: "累计互动",
                value: metric(totals.interactions),
                icon: Eye,
              },
              {
                label: "单篇平均观看",
                value: metric(totals.views / data.contentItems.length, {
                  maximumFractionDigits: 0,
                }),
                icon: Play,
              },
            ].map(({ label, value, icon: SummaryIcon }, index) => (
              <div
                key={label}
                className={`px-4 py-4 ${index % 2 ? "border-l" : ""} ${index >= 2 ? "border-t sm:border-t-0" : ""} sm:border-l sm:first:border-l-0 border-[var(--surface-inset)]`}
              >
                <div className="flex items-center gap-2 text-[var(--text-faint)]">
                  <SummaryIcon className="size-3.5" />
                  <span className="text-xs">{label}</span>
                </div>
                <p className="mt-2 text-xl font-semibold tracking-[-0.02em] text-[var(--foreground)]">
                  {value}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
          <div className="border-b border-[var(--border-faint)] px-4 py-3">
            <h2 className="text-base font-medium">发布时段表现</h2>
            <p className="mt-1 text-xs text-[var(--text-faint)]">
              按发布时刻分为四个时段，仅呈现数据；样本少于 3
              篇的时段弱化显示，不构成结论
            </p>
          </div>
          <table className="w-full text-left text-sm">
            <thead className="bg-[var(--surface-subtle)] text-[var(--text-faint)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">时段</th>
                <th className="px-3 py-2.5 text-right font-medium">笔记数</th>
                <th className="px-3 py-2.5 text-right font-medium">平均观看</th>
                <th className="px-3 py-2.5 text-right font-medium">平均涨粉</th>
              </tr>
            </thead>
            <tbody>
              {publishHourBuckets.map((bucket) => {
                const sparse = bucket.count > 0 && bucket.count < 3;
                const empty = bucket.count === 0;
                return (
                  <tr
                    key={bucket.label}
                    className={`border-t border-[var(--surface-inset)] ${empty || sparse ? "text-[var(--text-faint)]" : "text-[var(--text-body)]"}`}
                  >
                    <td className="px-4 py-2.5">{bucket.label}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {empty ? "—" : bucket.count}
                      {sparse && (
                        <span className="ml-1.5 rounded bg-[var(--surface-inset)] px-1 py-0.5 text-xs text-[var(--muted-foreground)]">
                          样本少
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {empty
                        ? "—"
                        : metric(bucket.avgViews, { maximumFractionDigits: 0 })}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {empty
                        ? "—"
                        : metric(bucket.avgFollowers, {
                            maximumFractionDigits: 1,
                          })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {tagGroups.length > 0 && (
          <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
            <div className="border-b border-[var(--border-faint)] px-4 py-3">
              <h2 className="text-base font-medium">选题标签表现</h2>
              <p className="mt-1 text-xs text-[var(--text-faint)]">
                按 AI 诊断或手动添加的标签分组，仅呈现数据；样本少于 3
                篇的标签弱化显示，不构成结论
              </p>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="bg-[var(--surface-subtle)] text-[var(--text-faint)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">标签</th>
                  <th className="px-3 py-2.5 text-right font-medium">笔记数</th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    平均观看
                  </th>
                  <th className="px-3 py-2.5 text-right font-medium">
                    平均涨粉
                  </th>
                </tr>
              </thead>
              <tbody>
                {tagGroups.map((group) => {
                  const sparse = group.count < 3;
                  return (
                    <tr
                      key={group.tag}
                      className={`border-t border-[var(--surface-inset)] ${sparse ? "text-[var(--text-faint)]" : "text-[var(--text-body)]"}`}
                    >
                      <td className="px-4 py-2.5">{group.tag}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {group.count}
                        {sparse && (
                          <span className="ml-1.5 rounded bg-[var(--surface-inset)] px-1 py-0.5 text-xs text-[var(--muted-foreground)]">
                            样本少
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {metric(group.avgViews, { maximumFractionDigits: 0 })}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {metric(group.avgFollowers, {
                          maximumFractionDigits: 1,
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </div>
      {editingItem && (
        <ContentItemDialog
          importId={data.id}
          item={editingItem}
          onClose={() => setEditingItemId(null)}
          onSaved={(updated) => {
            onContentUpdated(updated);
            setEditingItemId(null);
          }}
          onUpdated={onContentUpdated}
        />
      )}
      {diagnosisItem && (
        <ContentDiagnosisDialog
          item={diagnosisItem}
          onClose={() => setDiagnosisItemId(null)}
          retrying={triggeringId === diagnosisItem.id}
          onRetry={() => void triggerAnalysis(diagnosisItem)}
        />
      )}
    </motion.div>
  );
}

const compactDateTime: Intl.DateTimeFormatOptions = {
  month: "2-digit",
  day: "2-digit",
};

function signed(value: number, options?: Intl.NumberFormatOptions) {
  return `${value > 0 ? "+" : ""}${metric(value, options)}`;
}

// 阶段口径下每个数量指标下方附一行较上一阶段的增量；率指标不做差值，直接按该阶段的累计值计算
function ContentMetricCells({
  row,
  view,
  sortKey,
}: {
  row: ContentRow;
  view: ContentView;
  sortKey: ContentSortKey;
}) {
  if (!row.values) {
    const publishedAt = new Date(row.item.publishedAt);
    const reachAt =
      view === "current"
        ? null
        : new Date(publishedAt.getTime() + view * 24 * 60 * 60 * 1000);
    return (
      <td colSpan={8} className="px-3 py-2.5 text-right text-[var(--text-faint)]">
        {row.status === "pending"
          ? `发布未满 ${view} 天${reachAt ? `，${reachAt.toLocaleDateString("zh-CN", compactDateTime)} 后可查看` : ""}`
          : `发布第 ${view} 天前后没有同步数据`}
      </td>
    );
  }

  const { values, delta, estimated } = row;
  const rates = contentRates(values);
  const prefix = estimated ? "≈" : "";
  const cell = (
    key: ContentSortKey,
    text: string,
    deltaText?: string,
    className = "",
  ) => (
    <td
      className={`px-3 py-2.5 text-right tabular-nums ${className} ${sortKey === key ? "font-semibold text-[var(--foreground)]" : ""}`}
    >
      {prefix}
      {text}
      {deltaText !== undefined && (
        <span className="mt-0.5 block text-[11px] font-normal text-[var(--text-faint)]">
          {deltaText}
        </span>
      )}
    </td>
  );
  const deltaOf = (value: number | undefined) =>
    delta && value !== undefined
      ? signed(value, { maximumFractionDigits: 0 })
      : undefined;

  return (
    <>
      {cell(
        "impressions",
        metric(values.impressions, { maximumFractionDigits: 0 }),
        deltaOf(delta?.impressions),
      )}
      {cell(
        "views",
        metric(values.views, { maximumFractionDigits: 0 }),
        deltaOf(delta?.views),
      )}
      {cell("coverClickRate", percent(values.coverClickRate))}
      <td className="px-3 py-2.5 text-right tabular-nums">
        {prefix}
        {metric(interactionsOf(values), { maximumFractionDigits: 0 })}
        {delta && (
          <span className="mt-0.5 block text-[11px] text-[var(--text-faint)]">
            {signed(interactionsOf(delta), { maximumFractionDigits: 0 })}
          </span>
        )}
      </td>
      {cell(
        "followersGained",
        metric(values.followersGained, { maximumFractionDigits: 0 }),
        deltaOf(delta?.followersGained),
      )}
      {cell(
        "followRate",
        ratePercent(rates.followRate),
        undefined,
        "border-l border-[var(--surface-inset)]",
      )}
      {cell("favoriteRate", ratePercent(rates.favoriteRate))}
      {cell("engagementRate", ratePercent(rates.engagementRate))}
    </>
  );
}

function LongTailCell({ row }: { row: ContentRow }) {
  if (!row.longTail) {
    return (
      <td className="border-l border-[var(--surface-inset)] px-3 py-2.5 text-right text-[var(--text-faint)]">
        {row.longTailStatus === "pending" ? "未满 30 天" : "—"}
      </td>
    );
  }
  return (
    <td className="border-l border-[var(--surface-inset)] px-3 py-2.5 text-right tabular-nums">
      {signed(row.longTail.views, { maximumFractionDigits: 0 })}
      {row.longTail.share !== undefined && (
        <span className="mt-0.5 block text-[11px] text-[var(--text-faint)]">
          占总观看 {metric(row.longTail.share, { maximumFractionDigits: 1 })}%
        </span>
      )}
    </td>
  );
}
