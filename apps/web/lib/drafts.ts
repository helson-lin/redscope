import { studioStoredDraftSchema, type StudioDraftSummary, type StudioStoredDraft } from '@redscope/contracts'

/**
 * 草稿箱里显示的状态。
 * @param summary 草稿箱列表项。
 * @returns 未导出为「草稿」；已导出未关联为「待发布」；有关联建议为「待确认」；已关联为「已发布」。
 */
export function draftStatusLabel(summary: Pick<StudioDraftSummary, 'status' | 'exportedAt'>): string {
  if (summary.status === 'linked') return '已发布'
  if (summary.status === 'suggested') return '待确认'
  return summary.exportedAt ? '待发布' : '草稿'
}

/**
 * 找出某个选题最近编辑、可以继续写的草稿。
 * @param summaries 草稿箱列表（服务端已按最近更新倒序）。
 * @param topicId 选题 id。
 * @returns 该选题下有内容且尚未发布的第一篇草稿；没有时返回 null。
 */
export function latestDraftForTopic(summaries: StudioDraftSummary[], topicId: string): StudioDraftSummary | null {
  return summaries.find((summary) => summary.topicId === topicId && summary.hasContent && summary.status !== 'linked') ?? null
}

/**
 * 校验浏览器缓存或其他来源中的草稿；早期草稿没有 id 时补一个新的 id。
 * @param value 解析后的 JSON。
 * @param createId 生成 id 的函数，默认 crypto.randomUUID。
 * @returns 校验通过时为带 id 的草稿，否则为 null。
 */
export function parseStoredDraft(value: unknown, createId: () => string = () => crypto.randomUUID()): StudioStoredDraft | null {
  const candidate = value && typeof value === 'object' && !Array.isArray(value) && !(value as { id?: unknown }).id
    ? { ...value, id: createId() }
    : value
  const parsed = studioStoredDraftSchema.safeParse(candidate)
  return parsed.success ? parsed.data : null
}
