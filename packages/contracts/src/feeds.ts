import { z } from 'zod'

// 选题池：定时从信息源采集内容，去重、摘要后入库，再由 AI 每天挑出值得写的选题放进选题库。

/**
 * 信息源类型。Reddit、YouTube、Hacker News 都通过各自的 RSS 订阅地址采集；
 * github 通过官方搜索接口找近期高星的新仓库，github_trending 读取 github.com/trending 页面。
 */
export const feedSourceKindSchema = z.enum(['rss', 'reddit', 'youtube', 'hackernews', 'github', 'github_trending'])
export type FeedSourceKind = z.infer<typeof feedSourceKindSchema>

export const feedSourceKindLabels: Record<FeedSourceKind, string> = {
  rss: 'RSS',
  reddit: 'Reddit',
  youtube: 'YouTube',
  hackernews: 'Hacker News',
  github: 'GitHub 新项目',
  github_trending: 'GitHub Trending',
}

/**
 * 各类型信息源的「目标」字段：rss 为订阅地址，reddit 为子版块名，youtube 为频道 ID（UC 开头），
 * hackernews 为最低分数（数字字符串），github 为搜索条件（如 `topic:llm` 或 `language:typescript`，可为空），
 * github_trending 为「语言 周期」（如 `typescript weekly`；语言可省略，周期为 daily/weekly/monthly，默认 daily）。
 */
const targetSchema = z.string().trim().max(500)

const feedSourceFields = {
  name: z.string().trim().min(1).max(60),
  /** 选题时的来源权重：1 最低，5 最高。 */
  weight: z.number().int().min(1).max(5),
  enabled: z.boolean(),
}

export const feedSourceSchema = z.object({
  id: z.string().uuid(),
  kind: feedSourceKindSchema,
  target: targetSchema,
  ...feedSourceFields,
  lastFetchedAt: z.string().datetime().nullable(),
  lastError: z.string().nullable(),
  /** 上次采集新入库的条数。 */
  lastNewCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
})
export type FeedSource = z.infer<typeof feedSourceSchema>
export const feedSourceListSchema = z.array(feedSourceSchema)

export const feedSourceCreateSchema = z.object({
  kind: feedSourceKindSchema,
  target: targetSchema,
  name: feedSourceFields.name,
  weight: feedSourceFields.weight.default(3),
}).strict()
export type FeedSourceCreate = z.infer<typeof feedSourceCreateSchema>
export type FeedSourceCreateInput = z.input<typeof feedSourceCreateSchema>

export const feedSourceUpdateSchema = z.object(feedSourceFields).partial().strict()
export type FeedSourceUpdate = z.infer<typeof feedSourceUpdateSchema>

/** 内容状态：new 待选，picked 已被选成选题，ignored 被手动忽略。 */
export const feedItemStatusSchema = z.enum(['new', 'picked', 'ignored'])
export type FeedItemStatus = z.infer<typeof feedItemStatusSchema>

export const feedItemSchema = z.object({
  id: z.string().uuid(),
  sourceId: z.string().uuid().nullable(),
  sourceName: z.string(),
  sourceKind: feedSourceKindSchema,
  title: z.string(),
  url: z.string(),
  author: z.string(),
  /** 原文摘录（已去除 HTML）。 */
  excerpt: z.string(),
  /** 模型生成的中文摘要；未配置模型或尚未摘要时为 null。 */
  summary: z.string().nullable(),
  tags: z.array(z.string()),
  /** 与账号画像的相关度 0-10（摘要时由模型打分）；未填写账号画像或尚未摘要时为 null。 */
  relevance: z.number().int().min(0).max(10).nullable(),
  relevanceReason: z.string().nullable(),
  status: feedItemStatusSchema,
  topicId: z.string().uuid().nullable(),
  publishedAt: z.string().datetime().nullable(),
  fetchedAt: z.string().datetime(),
})
export type FeedItem = z.infer<typeof feedItemSchema>
export const feedItemListSchema = z.array(feedItemSchema)

export const feedItemUpdateSchema = z.object({ status: z.enum(['new', 'ignored']) }).strict()

export const feedJobKindSchema = z.enum(['collect', 'pick'])
export type FeedJobKind = z.infer<typeof feedJobKindSchema>

export const feedRunSchema = z.object({
  id: z.string().uuid(),
  kind: feedJobKindSchema,
  trigger: z.enum(['schedule', 'manual']),
  status: z.enum(['running', 'succeeded', 'failed']),
  /** 采集：sources/fetched/inserted/summarized/autoIgnored/failedSources；选题：candidates/topics/duplicates。 */
  stats: z.record(z.string(), z.number()),
  error: z.string().nullable(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
})
export type FeedRun = z.infer<typeof feedRunSchema>

export const feedStatusSchema = z.object({
  running: feedJobKindSchema.nullable(),
  /** 手动单独采集的信息源 id；全量采集、选题或空闲时为 null。 */
  runningSourceId: z.string().uuid().nullable(),
  lastCollect: feedRunSchema.nullable(),
  lastPick: feedRunSchema.nullable(),
  nextCollectAt: z.string().datetime().nullable(),
  /** 每天自动选题的北京时间小时（FEED_PICK_HOUR）。 */
  autoPickHour: z.number().int().min(0).max(23),
  /** 是否配置了文本模型；未配置时只采集、不摘要也不选题。 */
  modelConfigured: z.boolean(),
})
export type FeedStatus = z.infer<typeof feedStatusSchema>
