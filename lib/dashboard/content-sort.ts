import type { ContentGrowthMilestone, ContentGrowthValues, ContentGrowthWindow, ContentItemGrowth } from '@redscope/contracts'
import type { ContentItem } from '@/lib/xhs-import'
import { metric, percent, ratePercent } from '@/lib/dashboard/format'

export type ContentView = 'current' | ContentGrowthWindow

export const contentViewOptions: Array<{ key: ContentView; label: string }> = [
  { key: 'current', label: '当前累计' },
  { key: 7, label: '发布 7 天' },
  { key: 14, label: '发布 14 天' },
  { key: 30, label: '发布 30 天' },
]

export type ContentSortKey = 'publishedAt' | 'impressions' | 'views' | 'coverClickRate' | 'followersGained' | 'followRate' | 'favoriteRate' | 'engagementRate' | 'longTailViews'

export const contentSortOptions: Array<{ key: ContentSortKey; label: string }> = [
  { key: 'publishedAt', label: '时间' },
  { key: 'impressions', label: '曝光' },
  { key: 'views', label: '观看' },
  { key: 'coverClickRate', label: '点击率' },
  { key: 'followersGained', label: '涨粉' },
  { key: 'followRate', label: '转粉率' },
  { key: 'favoriteRate', label: '收藏率' },
  { key: 'engagementRate', label: '互动率' },
  { key: 'longTailViews', label: '长尾增长' },
]

export type ContentRow = {
  item: ContentItem
  // 当前口径下的数值；阶段口径下笔记未满 N 天或缺数据时为 null，status 说明原因
  values: ContentGrowthValues | null
  status: ContentGrowthMilestone['status']
  estimated: boolean
  // 较上一阶段（7→14、14→30 天）的增量，只在 14/30 天口径下有值
  delta: ContentGrowthValues | null
  // 发布满 30 天之后新增的观看；null 表示未满 30 天或缺第 30 天数据
  longTail: { views: number; share: number | undefined } | null
  longTailStatus: ContentGrowthMilestone['status']
}

const previousWindow: Record<ContentGrowthWindow, ContentGrowthWindow | null> = { 7: null, 14: 7, 30: 14 }

export function interactionsOf(values: ContentGrowthValues) {
  return values.likes + values.comments + values.favorites + values.shares
}

// 三个率都以观看为分母，单位与封面点击率一致（百分数）
function ratio(numerator: number, views: number) {
  return views > 0 ? (numerator / views) * 100 : undefined
}

export function contentRates(values: ContentGrowthValues) {
  return {
    followRate: ratio(values.followersGained, values.views),
    favoriteRate: ratio(values.favorites, values.views),
    engagementRate: ratio(interactionsOf(values), values.views),
  }
}

export function buildContentRow(item: ContentItem, growth: ContentItemGrowth | undefined, view: ContentView): ContentRow {
  const d30 = growth?.milestones[30]
  const longTail = d30?.status === 'ok'
    ? { views: Math.max(0, item.views - d30.values.views), share: item.views > 0 ? (Math.max(0, item.views - d30.values.views) / item.views) * 100 : undefined }
    : null
  const longTailStatus = d30?.status ?? 'missing'

  if (view === 'current') return { item, values: item, status: 'ok', estimated: false, delta: null, longTail, longTailStatus }

  const milestone = growth?.milestones[view]
  if (!milestone || milestone.status !== 'ok') return { item, values: null, status: milestone?.status ?? 'missing', estimated: false, delta: null, longTail, longTailStatus }

  const previousKey = previousWindow[view]
  const previous = previousKey ? growth.milestones[previousKey] : null
  const delta = previous?.status === 'ok'
    ? Object.fromEntries(Object.entries(milestone.values).map(([key, value]) => [key, value - previous.values[key as keyof ContentGrowthValues]])) as ContentGrowthValues
    : null
  return { item, values: milestone.values, status: 'ok', estimated: milestone.estimated || (previous?.status === 'ok' && previous.estimated), delta, longTail, longTailStatus }
}

export function contentSortValue(row: ContentRow, key: ContentSortKey): number | undefined {
  if (key === 'publishedAt') return new Date(row.item.publishedAt).getTime()
  if (key === 'longTailViews') return row.longTail?.views
  if (!row.values) return undefined
  if (key === 'followRate' || key === 'favoriteRate' || key === 'engagementRate') return contentRates(row.values)[key]
  return row.values[key]
}

// 缺值的行始终排在最后，不参与比较
export function compareContentRows(a: ContentRow, b: ContentRow, key: ContentSortKey) {
  const left = contentSortValue(a, key)
  const right = contentSortValue(b, key)
  if (left === undefined || right === undefined) return left === undefined ? (right === undefined ? 0 : 1) : -1
  return right - left
}

// 率类指标用汇总后再相除的加权均值，避免观看很少的笔记把均值拉偏
export function contentSortAverage(rows: ContentRow[], key: ContentSortKey) {
  if (key === 'publishedAt') return null
  if (key === 'followRate' || key === 'favoriteRate' || key === 'engagementRate' || key === 'coverClickRate') {
    const measured = rows.flatMap((row) => row.values ? [row.values] : [])
    const denominator = measured.reduce((sum, values) => sum + (key === 'coverClickRate' ? values.impressions : values.views), 0)
    if (!denominator) return null
    const numerator = measured.reduce((sum, values) => {
      if (key === 'coverClickRate') return sum + values.impressions * values.coverClickRate
      if (key === 'followRate') return sum + values.followersGained * 100
      if (key === 'favoriteRate') return sum + values.favorites * 100
      return sum + interactionsOf(values) * 100
    }, 0)
    return numerator / denominator
  }
  const available = rows.flatMap((row) => {
    const value = contentSortValue(row, key)
    return value === undefined ? [] : [value]
  })
  return available.length ? available.reduce((sum, value) => sum + value, 0) / available.length : null
}

export function formatContentAverage(key: ContentSortKey, value: number) {
  if (key === 'coverClickRate') return percent(value)
  if (key === 'followRate' || key === 'favoriteRate' || key === 'engagementRate') return ratePercent(value)
  return metric(value, { maximumFractionDigits: key === 'followersGained' ? 1 : 0 })
}
