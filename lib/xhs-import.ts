import { parseXhsWorkbook as parseWorkbook } from '@redscope/parsers'

export type { ContentItem, ImportedSheet, MetricKey, NoteDetail, NoteDetailMetricKey, NoteDetailSeriesMetricKey, NoteDetailSeriesPoint, TrendKey, TrendPoint, XhsImportResult } from '@redscope/contracts'
export { parseDateTimeValue, parseDateValue, parseHourValue, parseMetricNumber } from '@redscope/parsers'

export async function parseXhsWorkbook(file: File) {
  return parseWorkbook({ bytes: await file.arrayBuffer(), fileName: file.name, fileSize: file.size })
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function formatDate(date: string) {
  const [year, month, day] = date.split('-')
  return `${year}/${month}/${day}`
}
