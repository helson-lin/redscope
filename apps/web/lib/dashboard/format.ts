import type { XhsImportResult } from '@/lib/xhs-import'

export function metric(value: number | undefined, options?: Intl.NumberFormatOptions) {
  if (value === undefined) return '—'
  return new Intl.NumberFormat('zh-CN', options).format(value)
}

export function percent(value: number | undefined) {
  return value === undefined ? '—' : `${metric(value, { maximumFractionDigits: 1 })}%`
}

// 转粉率这类常低于 1% 的比率多保留一位小数，否则 0.71% 和 0.66% 都显示成 0.7%
export function ratePercent(value: number | undefined) {
  return value === undefined ? '—' : `${metric(value, { maximumFractionDigits: value < 1 ? 2 : 1 })}%`
}

/**
 * Label an import source for history and preview screens.
 * @param source Normalized report source.
 * @returns Display label; account reports include viewing, interaction, follower, and publishing data.
 * No exceptions or side effects.
 */
export function sourceLabel(source: XhsImportResult['source']) {
  if (source === 'xiaohongshu-30-day') return '小红书近 30 日账号数据'
  if (source === 'xiaohongshu-note-list') return '小红书笔记列表明细'
  if (source === 'xiaohongshu-note-detail') return '小红书单篇数据明细'
  return '通用表格'
}

export function toLocalDateTimeValue(value: string) {
  const date = new Date(value)
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}
