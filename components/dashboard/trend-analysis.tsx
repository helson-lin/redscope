'use client'

import { useState } from 'react'
import { motion } from 'motion/react'
import { UploadCloud } from 'lucide-react'
import { EmptyDashboard } from '@/components/dashboard/empty-dashboard'
import { TrendChart } from '@/components/dashboard/trend-chart'
import { ChartLegend, MetricCard, RangeControl, availableMetrics, buildPublishMarkers } from '@/components/dashboard/trend-parts'
import { formatDate, type MetricKey, type XhsImportResult } from '@/lib/xhs-import'
import { formatShortDate, formatTrendValue, splitRange, summarizeTrend, trendDates, trendMetricOf, trendMetrics, type TrendRange } from '@/lib/dashboard/trend-summary'

export function TrendAnalysis({ data, content, onImport }: { data: XhsImportResult | null; content?: XhsImportResult | null; onImport: () => void }) {
  const [range, setRange] = useState<TrendRange>(30)
  const [selected, setSelected] = useState<MetricKey>('views')

  if (!data) return <EmptyDashboard onImport={onImport} />

  const metrics = availableMetrics(data.trends, trendMetrics.map((entry) => entry.key))
  if (!metrics.length) return <EmptyDashboard onImport={onImport} />

  const chartMetric = metrics.includes(selected) ? selected : metrics[0]
  const { current } = splitRange(trendDates(data.trends), range)
  const summaries = metrics.map((key) => summarizeTrend(data, key, range))
  const chartSummary = summaries.find((summary) => summary.key === chartMetric)!
  const publishMarkers = buildPublishMarkers(content)
  const notesByDate = new Map(publishMarkers.map((marker) => [marker.date, marker.items.length]))
  const valueByDate = new Map(metrics.map((key) => [key, new Map((data.trends[key] ?? []).map((point) => [point.date, point.value]))]))
  const { label, kind } = trendMetricOf(chartMetric)

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="w-full">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">趋势分析</h1>
          <p className="mt-1.5 text-sm text-[var(--muted-foreground)]">{current.length ? `${formatDate(current[0])} – ${formatDate(current[current.length - 1])} · 按自然日统计` : '按自然日统计'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RangeControl value={range} onChange={setRange} layoutId="trend-range" />
          <button onClick={onImport} className="flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"><UploadCloud className="size-3.5" />导入新数据</button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {summaries.map((summary) => <MetricCard key={summary.key} summary={summary} range={range} selected={chartMetric === summary.key} onSelect={() => setSelected(summary.key)} />)}
      </div>

      <section className="mt-4 rounded-2xl bg-[var(--card)] shadow-[var(--surface-card-shadow)] p-5">
        <div className="mb-5 flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
          <div>
            <h2 className="text-base font-medium">{label}趋势</h2>
            <p className="mt-1 text-xs text-[var(--text-faint)]">近 {current.length} 天{kind === 'count' || kind === 'hours' ? '合计' : '整体'} <span className="font-medium tabular-nums text-[var(--text-secondary)]">{formatTrendValue(chartMetric, chartSummary.value)}</span>{chartSummary.previous !== undefined && <> · 前 {range} 天 <span className="tabular-nums">{formatTrendValue(chartMetric, chartSummary.previous)}</span></>}</p>
          </div>
          <ChartLegend label={`近 ${current.length} 天`} compareLabel={chartSummary.previousPoints.length === chartSummary.points.length ? `前 ${range} 天` : undefined} showMarkers={publishMarkers.some((marker) => current.includes(marker.date))} />
        </div>
        <TrendChart metricKey={chartMetric} points={chartSummary.points} comparePoints={chartSummary.previousPoints} compareLabel={`前 ${range} 天`} publishMarkers={publishMarkers} height={300} />
      </section>

      <section className="mt-4 overflow-hidden rounded-2xl bg-[var(--card)] shadow-[var(--surface-card-shadow)]">
        <div className="border-b border-[var(--viz-grid)] px-5 py-4">
          <h2 className="text-base font-medium">每日明细</h2>
          <p className="mt-1 text-xs text-[var(--text-faint)]">最近的日期在前</p>
        </div>
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] text-xs text-[var(--text-faint)]">
              <tr>
                <th scope="col" className="px-5 py-2.5 font-medium">日期</th>
                {metrics.map((key) => <th key={key} scope="col" className={`px-3 py-2.5 text-right font-medium transition-colors ${key === chartMetric ? 'bg-[var(--viz-series-1-tint)] text-[var(--viz-series-1-strong)]' : ''}`}>{trendMetricOf(key).label}</th>)}
                <th scope="col" className="px-5 py-2.5 text-right font-medium">发布</th>
              </tr>
            </thead>
            <tbody>
              {[...current].reverse().map((date) => (
                <tr key={date} className="border-t border-[var(--surface-inset)] text-[var(--text-body)] hover:bg-[var(--surface-subtle)]">
                  <th scope="row" className="px-5 py-2.5 font-normal tabular-nums text-[var(--muted-foreground)]">{formatShortDate(date)}</th>
                  {metrics.map((key) => <td key={key} className={`px-3 py-2.5 text-right tabular-nums transition-colors ${key === chartMetric ? 'bg-[var(--viz-series-1-tint)]/60 font-medium text-[var(--foreground)]' : ''}`}>{formatTrendValue(key, valueByDate.get(key)?.get(date))}</td>)}
                  <td className="px-5 py-2.5 text-right tabular-nums text-[var(--muted-foreground)]">{notesByDate.get(date) ? `${notesByDate.get(date)} 篇` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </motion.div>
  )
}
