import type { StudioDraft, StudioDraftRecordInput, TrackedDraft } from '@redscope/contracts'

/**
 * 从内容工坊草稿生成发布追踪记录的请求体。
 * @param draft 带 id 的草稿（导出或复制文案前由调用方补上 id）。
 * @param topicId 当前选题 id；为空时使用草稿里保存的 topicId。
 * @returns 记录请求体；标题使用编辑后的文案标题。
 * @throws Error 草稿没有 id 时。
 */
export function studioDraftRecordInput(draft: StudioDraft, topicId: string | null = null): StudioDraftRecordInput {
  if (!draft.id) throw new Error('草稿缺少 id，无法记录')
  return {
    id: draft.id,
    title: draft.copy.title.trim() || draft.source.title || '未命名草稿',
    sourceKind: draft.source.kind,
    sourceTitle: draft.source.title,
    sourceUrl: draft.source.url,
    ownWork: draft.source.ownWork,
    hasCards: Boolean(draft.cards),
    topicId: topicId ?? draft.topicId,
  }
}

/**
 * 按关联状态分组，供发布追踪页面分区展示。
 * @param drafts 追踪列表（服务端已按导出时间倒序）。
 * @returns suggested（待确认）、linked（已关联）、pending（待发布）三组，各自保持原顺序。
 */
export function groupTrackedDrafts(drafts: TrackedDraft[]) {
  return {
    suggested: drafts.filter((draft) => draft.status === 'suggested'),
    linked: drafts.filter((draft) => draft.status === 'linked'),
    pending: drafts.filter((draft) => draft.status === 'pending'),
  }
}

/**
 * 格式化同类分位。
 * @param value 0-100 的分位，或 null。
 * @returns 例如「同类 P80」；同类笔记不足时为「同类不足」。
 */
export function formatPercentile(value: number | null): string {
  return value === null ? '同类不足' : `同类 P${value}`
}
