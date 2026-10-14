import { z } from 'zod'
import { studioSourceKindSchema } from './content-studio.ts'

// 发布追踪与草稿箱：内容工坊自动保存草稿；导出或复制文案时记下导出时间，导入笔记列表后按标题关联到已发布的笔记，回流表现数据。

/** pending：等待发布或未找到对应笔记；suggested：标题相似，等待确认；linked：已关联。 */
export const draftLinkStatusSchema = z.enum(['pending', 'suggested', 'linked'])
export type DraftLinkStatus = z.infer<typeof draftLinkStatusSchema>

/** exact：标题规范化后完全一致；similar：标题相似（经用户确认后仍记为 similar）；manual：用户手动选择。 */
export const draftLinkMethodSchema = z.enum(['exact', 'similar', 'manual'])
export type DraftLinkMethod = z.infer<typeof draftLinkMethodSchema>

export const studioDraftRecordInputSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  sourceKind: studioSourceKindSchema,
  sourceTitle: z.string().max(300).default(''),
  sourceUrl: z.union([z.literal(''), z.string().url().max(500)]).default(''),
  ownWork: z.boolean().default(false),
  hasCards: z.boolean().default(false),
  topicId: z.string().uuid().nullable().default(null),
}).strict()
export type StudioDraftRecordInput = z.infer<typeof studioDraftRecordInputSchema>

export const studioDraftRecordSchema = studioDraftRecordInputSchema.extend({
  status: draftLinkStatusSchema,
  linkMethod: draftLinkMethodSchema.nullable(),
  linkScore: z.number().min(0).max(1).nullable(),
  sourceItemId: z.string().max(500).nullable(),
  /** 用户否决过的建议笔记，之后匹配时不再建议。 */
  rejectedItemIds: z.array(z.string().max(500)),
  /** 尚未导出（仍在草稿箱中编辑）时为 null；只有已导出的草稿参与发布追踪与关联。 */
  exportedAt: z.string().datetime().nullable(),
  linkedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
})
export type StudioDraftRecord = z.infer<typeof studioDraftRecordSchema>

export const publishedNoteSchema = z.object({
  sourceItemId: z.string().max(500),
  title: z.string().max(1000),
  publishedAt: z.string().datetime(),
  ageDays: z.number().int().nonnegative(),
  views: z.number().nonnegative(),
  likes: z.number().nonnegative(),
  comments: z.number().nonnegative(),
  favorites: z.number().nonnegative(),
  shares: z.number().nonnegative(),
  followersGained: z.number().nonnegative(),
  engagementRate: z.number().nullable(),
  /** 观看在同内容类型笔记中的百分位（0-100），同类不足时为 null。 */
  viewsPercentile: z.number().nullable(),
  engagementPercentile: z.number().nullable(),
})
export type PublishedNote = z.infer<typeof publishedNoteSchema>

/** 草稿记录及其关联笔记（linked 或 suggested 时有值，笔记不在最新列表中时为 null）。 */
export const trackedDraftSchema = studioDraftRecordSchema.extend({
  note: publishedNoteSchema.nullable(),
})
export type TrackedDraft = z.infer<typeof trackedDraftSchema>
export const trackedDraftListSchema = z.array(trackedDraftSchema)

/** 草稿箱列表项。hasContent 为 false 表示这条记录只有发布追踪信息，没有保存草稿内容（早期导出的记录）。 */
export const studioDraftSummarySchema = z.object({
  id: z.string().uuid(),
  title: z.string().max(200),
  sourceKind: studioSourceKindSchema,
  sourceTitle: z.string().max(300),
  topicId: z.string().uuid().nullable(),
  status: draftLinkStatusSchema,
  exportedAt: z.string().datetime().nullable(),
  linkedAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime(),
  hasContent: z.boolean(),
})
export type StudioDraftSummary = z.infer<typeof studioDraftSummarySchema>
export const studioDraftSummaryListSchema = z.array(studioDraftSummarySchema)

export const draftLinkRequestSchema = z.object({ sourceItemId: z.string().min(1).max(500) }).strict()
