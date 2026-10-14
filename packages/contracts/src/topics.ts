import { z } from 'zod'

// 选题库：把 AI 诊断、对话里的选题建议和运营自己的想法沉淀成可推进的生产任务。
export const topicStatusSchema = z.enum(['idea', 'planned', 'drafting', 'published', 'dropped'])
export type TopicStatus = z.infer<typeof topicStatusSchema>

export const topicStatusLabels: Record<TopicStatus, string> = {
  idea: '想法',
  planned: '已排期',
  drafting: '创作中',
  published: '已发布',
  dropped: '已放弃',
}

// feed：选题池里 AI 从采集内容中挑出的选题。
export const topicSourceSchema = z.enum(['diagnosis', 'chat', 'manual', 'feed'])
export type TopicSource = z.infer<typeof topicSourceSchema>

// 与 contentPillarSchema 一致；单独定义避免与 index.ts 循环依赖。
const pillarSchema = z.string().trim().min(1).max(12)

/** 选题依据的原始内容链接（来自选题池）。 */
export const topicSourceLinkSchema = z.object({ title: z.string().max(300), url: z.string().url().max(1000) })
export type TopicSourceLink = z.infer<typeof topicSourceLinkSchema>

const topicFields = {
  title: z.string().trim().min(1).max(100),
  angle: z.string().trim().max(1000),
  rationale: z.string().trim().max(2000),
  pillar: pillarSchema.nullable(),
  note: z.string().trim().max(1000),
}

export const topicSchema = z.object({
  id: z.string().uuid(),
  ...topicFields,
  status: topicStatusSchema,
  source: topicSourceSchema,
  sourceItemId: z.string().max(500).nullable(),
  sourceItemTitle: z.string().max(1000).nullable(),
  /** 选题池 AI 打出的 0-100 分，其他来源为 null。 */
  score: z.number().int().min(0).max(100).nullable(),
  sourceLinks: z.array(topicSourceLinkSchema).max(5),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
})
export type Topic = z.infer<typeof topicSchema>
export const topicListSchema = z.array(topicSchema)

export const topicCreateSchema = z.object({
  title: topicFields.title,
  angle: topicFields.angle.default(''),
  rationale: topicFields.rationale.default(''),
  pillar: topicFields.pillar.default(null),
  note: topicFields.note.default(''),
  source: topicSourceSchema.default('manual'),
  sourceItemId: z.string().min(1).max(500).nullable().default(null),
  sourceItemTitle: z.string().min(1).max(1000).nullable().default(null),
  score: z.number().int().min(0).max(100).nullable().default(null),
  sourceLinks: z.array(topicSourceLinkSchema).max(5).default([]),
}).strict()
export type TopicCreate = z.infer<typeof topicCreateSchema>
export type TopicCreateInput = z.input<typeof topicCreateSchema>

export const topicUpdateSchema = z.object({ ...topicFields, status: topicStatusSchema }).partial().strict()
export type TopicUpdate = z.infer<typeof topicUpdateSchema>
