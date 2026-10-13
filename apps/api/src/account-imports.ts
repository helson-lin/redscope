import type { XhsImportResult } from '@redscope/contracts'

/**
 * Combine complementary account metrics without mixing reporting periods.
 * @param reports Account snapshots; the latest snapshot defines the date range.
 * @returns Latest snapshot with merged metrics and trends, or null for no reports.
 * Inputs are not mutated. Non-account snapshots and other date ranges are ignored.
 */
export function mergeAccountImports(reports: XhsImportResult[]): XhsImportResult | null {
  const ordered = reports.filter((report) => report.source === 'xiaohongshu-30-day')
    .sort((a, b) => b.importedAt.localeCompare(a.importedAt) || b.id.localeCompare(a.id))
  const latest = ordered[0]
  if (!latest) return null
  const compatible = ordered.filter((report) => report.dateRange?.start === latest.dateRange?.start
    && report.dateRange?.end === latest.dateRange?.end)
  const metrics: XhsImportResult['metrics'] = {}
  const trends: XhsImportResult['trends'] = {}
  const seen = new Set<string>()
  // Pick the latest entire report of each category, including removal of old metrics.
  for (const report of compatible) {
    const category = report.sheets.find((sheet) => /^账号总体/.test(sheet.name))?.name ?? report.id
    if (seen.has(category)) continue
    seen.add(category)
    for (const [key, value] of Object.entries(report.metrics)) {
      if (!(key in metrics)) Object.assign(metrics, { [key]: value })
    }
    for (const [key, points] of Object.entries(report.trends)) {
      if (!(key in trends)) Object.assign(trends, { [key]: points })
    }
  }
  return { ...latest, metrics, trends }
}
