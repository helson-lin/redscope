'use client'

import { useState } from 'react'
import { motion } from 'motion/react'
import { Bookmark, Clock3, Eye, Heart, MessageCircle, MousePointerClick, Play, Share2, UploadCloud, UserMinus, UserPlus, UserRound, Users } from 'lucide-react'
import { EmptyDashboard } from '@/components/dashboard/empty-dashboard'
import { TrendChart } from '@/components/dashboard/trend-chart'
import { ChangeBadge, ChartLegend, MetricCard, RangeControl, buildPublishMarkers } from '@/components/dashboard/trend-parts'
import { formatDate, type MetricKey, type XhsImportResult } from '@/lib/xhs-import'
import { formatShortDate, formatTrendValue, splitRange, summarizeTrend, trendDates, trendMetricOf, type TrendRange } from '@/lib/dashboard/trend-summary'

const kpis: Array<{ key: MetricKey; icon: typeof Eye }> = [
  { key: 'impressions', icon: Eye },
  { key: 'views', icon: Play },
  { key: 'likes', icon: Heart },
  { key: 'comments', icon: MessageCircle },
  { key: 'netFollowers', icon: Users },
  { key: 'newFollowers', icon: UserPlus },
  { key: 'coverClickRate', icon: MousePointerClick },
  { key: 'completionRate', icon: Play },
  { key: 'favorites', icon: Bookmark },
  { key: 'shares', icon: Share2 },
  { key: 'unfollows', icon: UserMinus },
  { key: 'profileVisitors', icon: UserRound },
  { key: 'totalPosts', icon: UploadCloud },
  { key: 'videoPosts', icon: Play },
  { key: 'imagePosts', icon: UploadCloud },
  { key: 'averageWatchSeconds', icon: Clock3 },
  { key: 'totalWatchSeconds', icon: Clock3 },
]

/**
 * Render available account metrics and trends with optional note publication markers.
 * @param props Account snapshot, optional content snapshot, and import navigation callback.
 * @returns Overview charts or the empty state when account data is absent.
 * Interactions update local chart selection and may invoke onImport; no data is persisted.
 */
export function Overview({ data, content, onImport }: { data: XhsImportResult | null; content?: XhsImportResult | null; onImport: () => void }) {
  const [range, setRange] = useState<TrendRange>(30)
  const [chartMetric, setChartMetric] = useState<MetricKey>('views')

  if (!data) return <EmptyDashboard onImport={onImport} />

  const dates = trendDates(data.trends)
  const { current } = splitRange(dates, range)
  const summaries = kpis.map(({ key }) => summarizeTrend(data, key, range)).filter((summary) => summary.value !== undefined || summary.points.length > 0)
  const chartable = summaries.filter((summary) => summary.points.length > 0)
  const activeChartMetric = chartable.some((summary) => summary.key === chartMetric) ? chartMetric : chartable[0]?.key ?? 'views'
  const chartSummary = summarizeTrend(data, activeChartMetric, range)
  const publishMarkers = buildPublishMarkers(content)
  const periodSet = new Set(current)
  const periodNotes = publishMarkers.filter((marker) => periodSet.has(marker.date)).reduce((count, marker) => count + marker.items.length, 0)
  const peak = chartSummary.points.reduce<(typeof chartSummary.points)[number] | null>((best, point) => !best || point.value > best.value ? point : best, null)
  const completion = summarizeTrend(data, 'completionRate', range)
  const totalWatch = summarizeTrend(data, 'totalWatchSeconds', range)
  const { kind, label } = trendMetricOf(activeChartMetric)

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="w-full">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">数据概览</h1>
          <p className="mt-1.5 text-sm text-[var(--muted-foreground)]">{current.length ? `${formatDate(current[0])} – ${formatDate(current[current.length - 1])}` : data.dateRange ? `${formatDate(data.dateRange.start)} – ${formatDate(data.dateRange.end)}` : '当前导入数据'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RangeControl value={range} onChange={setRange} layoutId="overview-range" />
          <button onClick={onImport} className="flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"><UploadCloud className="size-3.5" />导入新数据</button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {summaries.map((summary) => <MetricCard key={summary.key} summary={summary} range={range} icon={kpis.find((item) => item.key === summary.key)?.icon} selected={activeChartMetric === summary.key} onSelect={summary.points.length ? () => setChartMetric(summary.key) : undefined} />)}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,1fr)]">
        <section className="rounded-2xl bg-[var(--card)] shadow-[var(--surface-card-shadow)] p-5">
          <div className="mb-5 flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
            <div>
              <h2 className="text-base font-medium">{label}趋势</h2>
              <p className="mt-1 text-xs text-[var(--text-faint)]">近 {current.length} 天{kind === 'count' ? '合计' : '整体'} <span className="font-medium tabular-nums text-[var(--text-secondary)]">{formatTrendValue(activeChartMetric, chartSummary.value)}</span> · 点击上方指标卡切换</p>
            </div>
            <ChartLegend label={`近 ${current.length} 天`} compareLabel={chartSummary.previousPoints.length === chartSummary.points.length ? `前 ${range} 天` : undefined} showMarkers={publishMarkers.some((marker) => periodSet.has(marker.date))} />
          </div>
          <TrendChart metricKey={activeChartMetric} points={chartSummary.points} comparePoints={chartSummary.previousPoints} compareLabel={`前 ${range} 天`} publishMarkers={publishMarkers} />
        </section>

        <section className="rounded-2xl bg-[var(--card)] shadow-[var(--surface-card-shadow)] p-5">
          <h2 className="text-base font-medium">本期摘要</h2>
          <p className="mt-1 text-xs text-[var(--text-faint)]">近 {current.length} 天{range < 30 ? `，对比前 ${range} 天` : ''}</p>
          <dl className="mt-4 divide-y divide-[var(--surface-inset)]">
            <SummaryRow label="视频完播率" value={formatTrendValue('completionRate', completion.value)} extra={range < 30 ? <ChangeBadge summary={completion} range={range} /> : null} />
            <SummaryRow label="总观看时长" value={formatTrendValue('totalWatchSeconds', totalWatch.value)} extra={range < 30 ? <ChangeBadge summary={totalWatch} range={range} /> : null} />
            <SummaryRow label={`${label}峰值日`} value={peak ? `${formatShortDate(peak.date)} · ${formatTrendValue(activeChartMetric, peak.value)}` : '—'} />
            <SummaryRow label="发布笔记" value={content ? `${periodNotes} 篇` : '—'} />
          </dl>
        </section>
      </div>
    </motion.div>
  )
}

function SummaryRow({ label, value, extra }: { label: string; value: string; extra?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <dt className="text-sm text-[var(--muted-foreground)]">{label}</dt>
      <dd className="flex items-center gap-2 text-right text-sm font-medium tabular-nums text-[var(--foreground)]">{value}{extra}</dd>
    </div>
  )
}
