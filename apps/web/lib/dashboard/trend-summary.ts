import type { MetricKey, TrendPoint, XhsImportResult } from '@/lib/xhs-import'
import { metric } from '@/lib/dashboard/format'

export type TrendRange = 7 | 14 | 30

export const trendRangeOptions: Array<{ key: TrendRange; label: string }> = [
  { key: 7, label: '近 7 天' },
  { key: 14, label: '近 14 天' },
  { key: 30, label: '近 30 天' },
]

type MetricKind = 'count' | 'percent' | 'seconds' | 'hours'

export const trendMetrics: Array<{ key: MetricKey; label: string; kind: MetricKind }> = [
  { key: 'impressions', label: '曝光', kind: 'count' },
  { key: 'views', label: '观看', kind: 'count' },
  { key: 'coverClickRate', label: '封面点击率', kind: 'percent' },
  { key: 'averageWatchSeconds', label: '平均观看时长', kind: 'seconds' },
  { key: 'completionRate', label: '视频完播率', kind: 'percent' },
  { key: 'totalWatchSeconds', label: '总观看时长', kind: 'hours' },
  { key: 'likes', label: '点赞数', kind: 'count' },
  { key: 'comments', label: '评论数', kind: 'count' },
  { key: 'favorites', label: '收藏数', kind: 'count' },
  { key: 'shares', label: '分享数', kind: 'count' },
  { key: 'netFollowers', label: '净涨粉', kind: 'count' },
  { key: 'newFollowers', label: '新增关注', kind: 'count' },
  { key: 'unfollows', label: '取消关注', kind: 'count' },
  { key: 'profileVisitors', label: '主页访客', kind: 'count' },
  { key: 'totalPosts', label: '总发布', kind: 'count' },
  { key: 'videoPosts', label: '发布视频', kind: 'count' },
  { key: 'imagePosts', label: '发布图文', kind: 'count' },
]

export function trendMetricOf(key: MetricKey) {
  return trendMetrics.find((entry) => entry.key === key)!
}

export function formatTrendValue(key: MetricKey, value: number | undefined) {
  if (value === undefined) return '—'
  const { kind } = trendMetricOf(key)
  if (kind === 'percent') return `${metric(value, { maximumFractionDigits: 1 })}%`
  if (kind === 'seconds') return `${metric(value, { maximumFractionDigits: 1 })} 秒`
  if (kind === 'hours') return `${metric(value / 3600, { maximumFractionDigits: value >= 36_000 ? 0 : 1 })} 小时`
  return metric(value, { maximumFractionDigits: 0 })
}

// 坐标轴上用紧凑写法，不带单位后缀（单位已在图表标题里说明）
export function formatTrendAxis(key: MetricKey, value: number) {
  const { kind } = trendMetricOf(key)
  if (kind === 'percent') return `${metric(value, { maximumFractionDigits: 1 })}%`
  if (kind === 'seconds') return `${metric(value, { maximumFractionDigits: 0 })}s`
  if (kind === 'hours') return `${metric(value / 3600, { maximumFractionDigits: 0 })}h`
  return new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

// 日期为 YYYY-MM-DD；按日期对齐多条序列，缺失的点不补 0
function byDate(points: TrendPoint[] | undefined) {
  return new Map((points ?? []).map((point) => [point.date, point.value]))
}

export function trendDates(trends: XhsImportResult['trends']) {
  return [...new Set(Object.values(trends).flatMap((points) => (points ?? []).map((point) => point.date)))].sort()
}

// 取最后 range 天作为本期，紧挨着的前 range 天作为上一周期；上一周期不完整时不给对比
export function splitRange(dates: string[], range: TrendRange) {
  const current = dates.slice(-range)
  const previous = dates.length >= range * 2 ? dates.slice(-range * 2, -range) : null
  return { current, previous }
}

function sum(values: Array<number | undefined>) {
  const present = values.filter((value): value is number => value !== undefined)
  return present.length ? present.reduce((total, value) => total + value, 0) : undefined
}

// 比率与均值用每日值按分母加权估算：点击率按曝光，完播率和平均时长按观看。
// 创作者中心的整期比率按去重人数计算，每日数据还原不出来，所以整期仍以导出表里的汇总值为准（见 summarizeTrend）
export function aggregateTrend(trends: XhsImportResult['trends'], key: MetricKey, dates: string[]) {
  if (!dates.length) return undefined
  const series = byDate(trends[key])
  const values = dates.map((date) => series.get(date))
  if (trendMetricOf(key).kind === 'count' || key === 'totalWatchSeconds') return sum(values)

  const weightKey: MetricKey = key === 'coverClickRate' ? 'impressions' : 'views'
  const weights = byDate(trends[weightKey])
  let weighted = 0
  let weightTotal = 0
  for (const date of dates) {
    const value = series.get(date)
    const weight = weights.get(date)
    if (value === undefined || !weight) continue
    weighted += value * weight
    weightTotal += weight
  }
  if (weightTotal) return weighted / weightTotal
  const present = values.filter((value): value is number => value !== undefined)
  return present.length ? present.reduce((total, value) => total + value, 0) / present.length : undefined
}

export type TrendSummary = {
  key: MetricKey
  value: number | undefined
  previous: number | undefined
  // 比率类指标给百分点差值，数量类给相对变化百分比
  change: { value: number; unit: '%' | 'pt' } | null
  points: TrendPoint[]
  // 上一周期的每日值，按天序与 points 对齐，用作对照线
  previousPoints: TrendPoint[]
  // 非整期的比率 / 时长由每日数据加权估算
  estimated: boolean
}

export function summarizeTrend(data: Pick<XhsImportResult, 'trends' | 'metrics'>, key: MetricKey, range: TrendRange): TrendSummary {
  const { trends } = data
  const dates = trendDates(trends)
  const { current, previous } = splitRange(dates, range)
  const coversAll = current.length === dates.length
  const value = coversAll && data.metrics[key] !== undefined ? data.metrics[key] : aggregateTrend(trends, key, current)
  const previousValue = previous ? aggregateTrend(trends, key, previous) : undefined
  const currentSet = new Set(current)
  const points = (trends[key] ?? []).filter((point) => currentSet.has(point.date))
  const previousSet = new Set(previous ?? [])
  const previousPoints = (trends[key] ?? []).filter((point) => previousSet.has(point.date))

  let change: TrendSummary['change'] = null
  if (value !== undefined && previousValue !== undefined) {
    if (trendMetricOf(key).kind === 'percent') change = { value: value - previousValue, unit: 'pt' }
    else if (previousValue > 0) change = { value: ((value - previousValue) / previousValue) * 100, unit: '%' }
  }
  return { key, value, previous: previousValue, change, points, previousPoints, estimated: !coversAll && trendMetricOf(key).kind !== 'count' && trendMetricOf(key).kind !== 'hours' }
}

export function formatChange(change: NonNullable<TrendSummary['change']>, spoken = false) {
  const sign = change.value > 0 ? (spoken ? '增加 ' : '+') : change.value < 0 ? (spoken ? '减少 ' : '−') : ''
  const unit = change.unit === 'pt' ? (spoken ? ' 个百分点' : 'pt') : '%'
  return `${sign}${metric(Math.abs(change.value), { maximumFractionDigits: 1 })}${unit}`
}

export function formatShortDate(date: string) {
  return date.slice(5).replace('-', '/')
}
