'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import type { MetricKey, TrendPoint } from '@/lib/xhs-import'
import { buildAreaPath, buildDateTicks, buildSmoothPath, chartCoordinates, niceMaximum, type ChartFrame } from '@/lib/dashboard/trend-chart-math'
import { formatShortDate, formatTrendAxis, formatTrendValue, trendMetricOf } from '@/lib/dashboard/trend-summary'
import { EASE_OUT } from '@/lib/ease'

export type PublishMarker = { date: string; items: Array<{ id: string; title: string; views: number }> }

// 颜色取自 globals.css 的 --viz-* 令牌；SVG 表现属性不解析 var()，所以一律写在 style 里
const series = 'var(--viz-series-1)'
const context = 'var(--viz-context)'

export function TrendChart({ metricKey, points, comparePoints = [], compareLabel = '上一周期', publishMarkers = [], height = 248 }: { metricKey: MetricKey; points: TrendPoint[]; comparePoints?: TrendPoint[]; compareLabel?: string; publishMarkers?: PublishMarker[]; height?: number }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const reduceMotion = useReducedMotion()
  const gradientId = `trend-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const { label } = trendMetricOf(metricKey)

  // 按容器实际像素宽度绘制，文字不会随 viewBox 缩放变形
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  useEffect(() => { setActiveIndex(null) }, [metricKey, points.length])

  if (!points.length) {
    return <div className="flex items-center justify-center rounded-lg bg-[var(--surface-subtle)] text-xs text-[var(--text-faint)]" style={{ height }}>这段时间没有「{label}」数据</div>
  }

  const values = points.map((point) => point.value)
  // 对照线按天序对齐本期：第 i 天对第 i 天，只在两段长度一致时画，避免错位误读
  const compare = comparePoints.length === points.length ? comparePoints : []
  const maximum = niceMaximum(Math.max(...values, ...compare.map((point) => point.value)) * 1.08)
  const tickLabels = [0, 1, 2, 3, 4].map((step) => formatTrendAxis(metricKey, maximum * step / 4))
  const left = Math.max(28, ...tickLabels.map((text) => text.length * 6.5)) + 10
  const frame: ChartFrame = { width: Math.max(width, 1), height, left, right: 12, top: 12, bottom: 28 }
  const baselineY = frame.height - frame.bottom
  const coordinates = chartCoordinates(frame, points, maximum)
  const linePath = buildSmoothPath(coordinates)
  const areaPath = buildAreaPath(coordinates, baselineY)
  const comparePath = compare.length ? buildSmoothPath(chartCoordinates(frame, compare, maximum)) : ''
  const yTicks = [0, 1, 2, 3, 4].map((step) => ({ value: maximum * step / 4, y: baselineY - (baselineY - frame.top) * step / 4 }))
  const xTicks = buildDateTicks(points, width < 480 ? 3 : 5)

  // 发布点只画在曲线覆盖的日期上，找不到对应日期就跳过，不钳制到边缘
  const markerByDate = new Map(publishMarkers.map((marker) => [marker.date, marker]))
  const markers = points.flatMap((point, index) => {
    const marker = markerByDate.get(point.date)
    return marker ? [{ ...marker, index, x: coordinates[index].x }] : []
  })

  const active = activeIndex === null ? null : { point: points[activeIndex], comparePoint: compare[activeIndex], coordinate: coordinates[activeIndex], marker: markerByDate.get(points[activeIndex].date) }
  const peakIndex = values.indexOf(Math.max(...values))
  const description = `${formatShortDate(points[0].date)} 至 ${formatShortDate(points[points.length - 1].date)} 的每日${label}。峰值 ${formatShortDate(points[peakIndex].date)} ${formatTrendValue(metricKey, values[peakIndex])}，最近一天 ${formatTrendValue(metricKey, values[values.length - 1])}。${markers.length ? `期间有 ${markers.reduce((count, marker) => count + marker.items.length, 0)} 篇笔记发布。` : ''}使用左右方向键逐日查看。`

  const indexFromPointer = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect || points.length === 1) return 0
    const ratio = (clientX - rect.left - frame.left) / (frame.width - frame.left - frame.right)
    return Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1))))
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      const step = event.key === 'ArrowRight' ? 1 : -1
      setActiveIndex((current) => Math.min(points.length - 1, Math.max(0, (current ?? (step > 0 ? -1 : points.length)) + step)))
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setActiveIndex(event.key === 'Home' ? 0 : points.length - 1)
    } else if (event.key === 'Escape') {
      setActiveIndex(null)
    }
  }

  const tooltipAlign = active ? (active.coordinate.x < frame.width * 0.2 ? 'start' : active.coordinate.x > frame.width * 0.8 ? 'end' : 'center') : 'center'

  return (
    <div
      ref={containerRef}
      role="group"
      tabIndex={0}
      aria-roledescription="折线图"
      aria-label={`每日${label}趋势`}
      aria-describedby={`${gradientId}-desc`}
      onKeyDown={handleKeyDown}
      onPointerMove={(event) => setActiveIndex(indexFromPointer(event.clientX))}
      onPointerLeave={() => setActiveIndex(null)}
      onBlur={() => setActiveIndex(null)}
      className="relative w-full touch-pan-y rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25"
      style={{ height }}
    >
      <p id={`${gradientId}-desc`} className="sr-only">{description}</p>
      <p className="sr-only" aria-live="polite">{active ? `${formatShortDate(active.point.date)}，${label} ${formatTrendValue(metricKey, active.point.value)}${active.comparePoint ? `，${compareLabel}同期 ${formatTrendValue(metricKey, active.comparePoint.value)}` : ''}${active.marker ? `，发布 ${active.marker.items.length} 篇笔记` : ''}` : ''}</p>
      {width > 0 && (
        <svg width={frame.width} height={frame.height} className="block overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style={{ stopColor: series, stopOpacity: 0.12 }} />
              <stop offset="100%" style={{ stopColor: series, stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          {yTicks.map((tick) => (
            <g key={tick.value}>
              <line x1={frame.left} x2={frame.width - frame.right} y1={tick.y} y2={tick.y} style={{ stroke: tick.value === 0 ? 'var(--viz-baseline)' : 'var(--viz-grid)' }} />
              <text x={frame.left - 10} y={tick.y + 4} textAnchor="end" fontSize="11" style={{ fill: 'var(--viz-axis-text)' }} className="tabular-nums">{formatTrendAxis(metricKey, tick.value)}</text>
            </g>
          ))}
          {xTicks.map((tick) => (
            <text key={tick.date} x={coordinates[tick.index].x} y={frame.height - 8} textAnchor={tick.index === 0 ? 'start' : tick.index === points.length - 1 ? 'end' : 'middle'} fontSize="11" style={{ fill: 'var(--viz-axis-text)' }} className="tabular-nums">{formatShortDate(tick.date)}</text>
          ))}

          <motion.path
            key={`area-${metricKey}-${points.length}`}
            d={areaPath}
            fill={`url(#${gradientId})`}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, ease: EASE_OUT, delay: 0.15 }}
          />
          {comparePath && <path d={comparePath} fill="none" style={{ stroke: context }} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
          <motion.path
            key={`line-${metricKey}-${points.length}`}
            d={linePath}
            fill="none"
            style={{ stroke: series }}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={reduceMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.7, ease: EASE_OUT }}
          />

          {markers.map((marker) => (
            <circle key={marker.date} cx={marker.x} cy={baselineY} r={active?.point.date === marker.date ? 4 : 3} fill="#fff" style={{ stroke: 'var(--viz-marker)' }} strokeWidth="1.5" />
          ))}

          {active && (
            <g>
              <line x1={active.coordinate.x} x2={active.coordinate.x} y1={frame.top} y2={baselineY} style={{ stroke: 'var(--viz-baseline)' }} />
              {active.comparePoint && <circle cx={active.coordinate.x} cy={chartCoordinates(frame, [active.comparePoint], maximum)[0].y} r="3" fill="#fff" style={{ stroke: context }} strokeWidth="1.5" />}
              <circle cx={active.coordinate.x} cy={active.coordinate.y} r="8" style={{ fill: series, fillOpacity: 0.12 }} />
              <circle cx={active.coordinate.x} cy={active.coordinate.y} r="4" fill="#fff" style={{ stroke: series }} strokeWidth="2" />
            </g>
          )}
        </svg>
      )}

      {active && (
        <div
          aria-hidden
          className="pointer-events-none absolute z-10 w-max max-w-[240px] rounded-lg border border-[var(--border)] bg-[var(--card)]/95 px-3 py-2 text-xs shadow-[0_6px_20px_rgba(0, 0, 0,.08)] backdrop-blur-sm"
          style={{
            left: active.coordinate.x,
            top: Math.max(0, active.coordinate.y - 12),
            transform: `translate(${tooltipAlign === 'start' ? '-12px' : tooltipAlign === 'end' ? 'calc(-100% + 12px)' : '-50%'}, -100%)`,
          }}
        >
          <p className="text-[var(--text-faint)]">{formatShortDate(active.point.date)}</p>
          <p className="mt-1 flex items-center justify-between gap-4"><span className="flex items-center gap-1.5 text-[var(--muted-foreground)]"><i className="h-0.5 w-3 rounded-full bg-[var(--viz-series-1)]" />{label}</span><span className="text-sm font-semibold tabular-nums text-[var(--foreground)]">{formatTrendValue(metricKey, active.point.value)}</span></p>
          {active.comparePoint && <p className="mt-0.5 flex items-center justify-between gap-4"><span className="flex items-center gap-1.5 text-[var(--muted-foreground)]"><i className="h-0.5 w-3 rounded-full bg-[var(--viz-context)]" />{compareLabel} · {formatShortDate(active.comparePoint.date)}</span><span className="tabular-nums text-[var(--text-secondary)]">{formatTrendValue(metricKey, active.comparePoint.value)}</span></p>}
          {active.marker && (
            <div className="mt-2 border-t border-[var(--surface-inset)] pt-2">
              <p className="text-[var(--text-faint)]">当天发布 {active.marker.items.length} 篇</p>
              <ul className="mt-1 space-y-1">
                {active.marker.items.slice(0, 3).map((item) => <li key={item.id} className="truncate text-[var(--text-body)]">{item.title}</li>)}
                {active.marker.items.length > 3 && <li className="text-[var(--text-faint)]">另有 {active.marker.items.length - 3} 篇</li>}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// 指标卡片里的迷你走势，只表达形状，不带坐标轴。
// 同屏多张卡片时只有选中的那张用序列色，其余退为浅灰，视线自然落到当前图表对应的指标上
export function Sparkline({ points, emphasized = true, className = '' }: { points: TrendPoint[]; emphasized?: boolean; className?: string }) {
  const gradientId = `trend-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  if (points.length < 2) return <div className={className} />
  const frame: ChartFrame = { width: 100, height: 32, left: 0, right: 0, top: 3, bottom: 3 }
  const maximum = Math.max(...points.map((point) => point.value)) || 1
  const coordinates = chartCoordinates(frame, points, maximum)
  const color = emphasized ? series : 'var(--viz-muted)'
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={className} aria-hidden>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: color, stopOpacity: emphasized ? 0.14 : 0.08 }} />
          <stop offset="100%" style={{ stopColor: color, stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <path d={buildAreaPath(coordinates, 32)} fill={`url(#${gradientId})`} />
      <path d={buildSmoothPath(coordinates)} fill="none" style={{ stroke: color, transition: 'stroke 200ms ease-out' }} strokeWidth={emphasized ? 1.75 : 1.25} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
