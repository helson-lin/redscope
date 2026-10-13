'use client'

import { motion } from 'motion/react'
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from 'lucide-react'
import type { MetricKey, XhsImportResult } from '@/lib/xhs-import'
import { Sparkline, type PublishMarker } from '@/components/dashboard/trend-chart'
import { SPRING_LAYOUT } from '@/lib/ease'
import { formatChange, formatTrendValue, trendMetricOf, trendRangeOptions, type TrendRange, type TrendSummary } from '@/lib/dashboard/trend-summary'

export function SegmentedControl<T extends string | number>({ label, options, value, onChange, layoutId }: {
  label: string
  options: Array<{ key: T; label: string }>
  value: T
  onChange: (value: T) => void
  layoutId: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg bg-[var(--surface-inset)] p-0.5">
      {options.map((option) => {
        const selected = option.key === value
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.key)}
            className={`relative shrink-0 rounded-md px-2.5 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25 ${selected ? 'font-medium text-[var(--foreground)]' : 'text-[var(--muted-foreground)] hover:text-[var(--text-body)]'}`}
          >
            {selected && <motion.span layoutId={layoutId} transition={SPRING_LAYOUT} className="absolute inset-0 rounded-md bg-[var(--card)] shadow-[0_1px_2px_rgba(0, 0, 0,.08)]" />}
            <span className="relative">{option.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export function RangeControl({ value, onChange, layoutId }: { value: TrendRange; onChange: (value: TrendRange) => void; layoutId: string }) {
  return <SegmentedControl label="统计周期" options={trendRangeOptions} value={value} onChange={onChange} layoutId={layoutId} />
}

// 涨跌用符号 + 箭头 + 颜色三重表达，不只依赖颜色
export function ChangeBadge({ summary, range }: { summary: TrendSummary; range: TrendRange }) {
  if (!summary.change) return null
  const { value } = summary.change
  const flat = Math.abs(value) < 0.05
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight
  // 中文语境下数据涨跌用「涨红跌绿」，与语义色的好坏无关，因此这里反过来用 critical（红）表示上涨、good（绿）表示下跌
  const tone = flat ? 'bg-[var(--surface-inset)] text-[var(--text-secondary)]' : value > 0 ? 'bg-[var(--status-critical-tint)] text-[var(--status-critical-text)]' : 'bg-[var(--status-good-tint)] text-[var(--status-good-text)]'
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${tone}`} title={`较前 ${range} 天`}>
      <Icon className="size-3" aria-hidden />
      <span aria-hidden>{formatChange(summary.change)}</span>
      <span className="sr-only">较前 {range} 天{formatChange(summary.change, true)}</span>
    </span>
  )
}

export function MetricCard({ summary, range, icon: Icon, selected, onSelect }: {
  summary: TrendSummary
  range: TrendRange
  icon?: LucideIcon
  selected?: boolean
  onSelect?: () => void
}) {
  const { label } = trendMetricOf(summary.key)
  const body = (
    <>
      <div className="flex items-center justify-between text-[var(--muted-foreground)]">
        <span className="text-sm">{label}</span>
        {Icon && <Icon className="size-3.5" aria-hidden />}
      </div>
      <div className="mt-4 flex items-end justify-between gap-2">
        <p className="text-[1.625rem] font-semibold leading-none tracking-[-0.03em] text-[var(--foreground)] tabular-nums">{summary.estimated && summary.value !== undefined && <span className="mr-0.5 text-lg font-normal text-[var(--text-faint)]" title="由每日数据加权估算">≈</span>}{formatTrendValue(summary.key, summary.value)}</p>
        <ChangeBadge summary={summary} range={range} />
      </div>
      <Sparkline points={summary.points} emphasized={!onSelect || !!selected} className="mt-4 h-8 w-full" />
    </>
  )
  const base = 'rounded-2xl bg-[var(--card)] p-4 text-left'
  if (!onSelect) return <div className={`${base} shadow-[var(--surface-card-shadow)]`}>{body}</div>
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`${base} relative transition-[box-shadow,translate,scale] duration-200 ease-out active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25 motion-reduce:transition-none ${selected ? '-translate-y-px shadow-[var(--surface-card-shadow-active)]' : 'shadow-[var(--surface-card-shadow)] hover:shadow-[var(--surface-card-shadow-hover)]'}`}
    >
      {body}
    </button>
  )
}

// publishedAt 是 UTC ISO 字符串，趋势点的 date 是北京时间自然日；必须还原成本地日期分量再匹配，不能直接 slice(0, 10)
export function buildPublishMarkers(content: XhsImportResult | null | undefined): PublishMarker[] {
  const byDate = new Map<string, PublishMarker['items']>()
  for (const item of content?.contentItems ?? []) {
    const published = new Date(item.publishedAt)
    const date = `${published.getFullYear()}-${String(published.getMonth() + 1).padStart(2, '0')}-${String(published.getDate()).padStart(2, '0')}`
    const items = byDate.get(date) ?? []
    items.push({ id: item.id, title: item.title, views: item.views })
    byDate.set(date, items)
  }
  return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, items]) => ({ date, items }))
}

export function availableMetrics(trends: XhsImportResult['trends'], keys: MetricKey[]) {
  return keys.filter((key) => (trends[key]?.length ?? 0) > 0)
}

export function ChartLegend({ label, compareLabel, showMarkers }: { label: string; compareLabel?: string; showMarkers?: boolean }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]" aria-label="图例">
      <li className="flex items-center gap-1.5"><i className="h-0.5 w-3.5 rounded-full bg-[var(--viz-series-1)]" aria-hidden />{label}</li>
      {compareLabel && <li className="flex items-center gap-1.5"><i className="h-0.5 w-3.5 rounded-full bg-[var(--viz-context)]" aria-hidden />{compareLabel}</li>}
      {showMarkers && <li className="flex items-center gap-1.5"><i className="size-2 rounded-full border-[1.5px] border-[var(--viz-marker)] bg-[var(--card)]" aria-hidden />笔记发布日</li>}
    </ul>
  )
}
