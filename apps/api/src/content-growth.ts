import { contentGrowthWindows, type ContentGrowthMilestone, type ContentGrowthValues, type ContentGrowthWindow, type ContentItemGrowth } from '@redscope/contracts'

export type GrowthSnapshot = ContentGrowthValues & { importedAt: Date }

const hour = 60 * 60 * 1000
const day = 24 * hour

// 快照落在边界 ±6 小时内视为「当天的值」，直接取最近的一次。
export const exactToleranceMs = 6 * hour
// 否则用边界前后各一次快照线性插值；两次快照相隔超过 3 天就不再估算，宁可留空。
export const interpolationSpanMs = 72 * hour

const valueKeys = ['impressions', 'views', 'coverClickRate', 'likes', 'comments', 'favorites', 'shares', 'followersGained'] as const

function pickValues(snapshot: GrowthSnapshot): ContentGrowthValues {
  return Object.fromEntries(valueKeys.map((key) => [key, snapshot[key]])) as ContentGrowthValues
}

export function milestoneAt(snapshots: GrowthSnapshot[], boundary: number, referenceAt: number): ContentGrowthMilestone {
  if (boundary > referenceAt) return { status: 'pending' }

  let nearest: GrowthSnapshot | undefined
  let before: GrowthSnapshot | undefined
  let after: GrowthSnapshot | undefined
  for (const snapshot of snapshots) {
    const time = snapshot.importedAt.getTime()
    if (!nearest || Math.abs(time - boundary) < Math.abs(nearest.importedAt.getTime() - boundary)) nearest = snapshot
    if (time <= boundary && (!before || time > before.importedAt.getTime())) before = snapshot
    if (time >= boundary && (!after || time < after.importedAt.getTime())) after = snapshot
  }

  if (nearest && Math.abs(nearest.importedAt.getTime() - boundary) <= exactToleranceMs) {
    return { status: 'ok', estimated: false, values: pickValues(nearest) }
  }
  if (!before || !after) return { status: 'missing' }

  const start = before.importedAt.getTime()
  const span = after.importedAt.getTime() - start
  if (span > interpolationSpanMs) return { status: 'missing' }

  const ratio = (boundary - start) / span
  const values = Object.fromEntries(valueKeys.map((key) => [key, before[key] + (after[key] - before[key]) * ratio])) as ContentGrowthValues
  return { status: 'ok', estimated: true, values }
}

export function buildContentItemGrowth(id: string, publishedAt: Date, snapshots: GrowthSnapshot[], referenceAt: Date): ContentItemGrowth {
  const milestones = Object.fromEntries(contentGrowthWindows.map((window) => [
    window,
    milestoneAt(snapshots, publishedAt.getTime() + window * day, referenceAt.getTime()),
  ])) as Record<ContentGrowthWindow, ContentGrowthMilestone>
  return { id, milestones }
}
