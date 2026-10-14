import { z } from 'zod'

export const metricKeySchema = z.enum([
  'impressions',
  'views',
  'coverClickRate',
  'averageWatchSeconds',
  'totalWatchSeconds',
  'completionRate',
  'likes',
  'comments',
  'favorites',
  'shares',
  'netFollowers',
  'newFollowers',
  'unfollows',
  'profileVisitors',
  'totalPosts',
  'videoPosts',
  'imagePosts',
])

export type MetricKey = z.infer<typeof metricKeySchema>
export type TrendKey = MetricKey

export const trendPointSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  value: z.number().finite(),
  rawValue: z.union([z.string(), z.number()]),
})

export type TrendPoint = z.infer<typeof trendPointSchema>

export const importedSheetSchema = z.object({
  name: z.string().min(1),
  headers: z.array(z.string()),
  rows: z.array(z.array(z.union([z.string(), z.number(), z.null()]))),
  recognizedAs: z.string().min(1),
  validRows: z.number().int().nonnegative(),
  issueRows: z.number().int().nonnegative(),
})

export type ImportedSheet = z.infer<typeof importedSheetSchema>

export const storedFileSchema = z.object({
  bucket: z.string().min(1).max(255),
  key: z.string().min(1).max(1024),
  etag: z.string().max(255).nullable(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  contentType: z.string().min(1).max(255),
})

export type StoredFile = z.infer<typeof storedFileSchema>

export const agentStatusSchema = z.enum(['not-analyzed', 'queued', 'completed', 'failed'])

export const topicSuggestionSchema = z.object({
  title: z.string().min(1).max(500),
  // 所属内容支柱（账号画像有支柱时由 AI 选择，不属于任何支柱时缺省）
  pillar: z.string().min(1).max(12).optional(),
  angle: z.string().max(1000).optional(),
  rationale: z.string().max(2000).optional(),
})

export type TopicSuggestion = z.infer<typeof topicSuggestionSchema>

export const agentAnalysisSchema = z.object({
  summary: z.string().min(1).max(1000),
  strengths: z.array(z.string().min(1).max(500)).max(10),
  issues: z.array(z.string().min(1).max(500)).max(10),
  titleAdvice: z.string().min(1).max(1000),
})

export type AgentAnalysis = z.infer<typeof agentAnalysisSchema>

export const contentItemTagSchema = z.string().min(1).max(20)

export const contentItemSchema = z.object({
  id: z.string().min(1).max(500),
  title: z.string().min(1).max(1000),
  publishedAt: z.string().datetime(),
  contentType: z.string().min(1).max(100),
  impressions: z.number().finite().nonnegative(),
  views: z.number().finite().nonnegative(),
  coverClickRate: z.number().finite().nonnegative(),
  likes: z.number().finite().nonnegative(),
  comments: z.number().finite().nonnegative(),
  favorites: z.number().finite().nonnegative(),
  followersGained: z.number().finite().nonnegative(),
  shares: z.number().finite().nonnegative(),
  averageWatchSeconds: z.number().finite().nonnegative(),
  danmaku: z.number().finite().nonnegative(),
  cover: storedFileSchema.nullable().default(null),
  agentStatus: agentStatusSchema.default('not-analyzed'),
  agentAnalysis: agentAnalysisSchema.nullable().default(null),
  topicSuggestions: z.array(topicSuggestionSchema).default([]),
  analyzedAt: z.string().datetime().nullable().default(null),
  tags: z.array(contentItemTagSchema).max(8).default([]),
  agentError: z.string().max(2000).nullable().default(null),
})

export type ContentItem = z.infer<typeof contentItemSchema>

export const contentItemUpdateSchema = contentItemSchema.pick({
  title: true,
  publishedAt: true,
  contentType: true,
  impressions: true,
  views: true,
  coverClickRate: true,
  likes: true,
  comments: true,
  favorites: true,
  followersGained: true,
  shares: true,
  averageWatchSeconds: true,
  danmaku: true,
  tags: true,
}).strict()

export type ContentItemUpdate = z.infer<typeof contentItemUpdateSchema>

// 单篇作品数据明细的 14 个标量指标：7 个基础指标 + 各自对应的粉丝占比。
export const noteDetailMetricKeySchema = z.enum([
  'impressions',
  'views',
  'coverClickRate',
  'averageWatchSeconds',
  'completionRate',
  'exitRate2s',
  'followersGained',
  'impressionsFanShare',
  'viewsFanShare',
  'coverClickRateFanShare',
  'averageWatchSecondsFanShare',
  'completionRateFanShare',
  'exitRate2sFanShare',
])

export type NoteDetailMetricKey = z.infer<typeof noteDetailMetricKeySchema>

// 小时级/日级衰减曲线只覆盖这 7 个过程指标，不含粉丝占比拆分。
export const noteDetailSeriesMetricKeySchema = z.enum([
  'impressions',
  'views',
  'coverClickRate',
  'averageWatchSeconds',
  'completionRate',
  'exitRate2s',
  'followersGained',
])

export type NoteDetailSeriesMetricKey = z.infer<typeof noteDetailSeriesMetricKeySchema>

export const noteDetailSeriesPointSchema = z.object({
  metric: noteDetailSeriesMetricKeySchema,
  granularity: z.enum(['day', 'hour']),
  occurredAt: z.string().datetime(),
  value: z.number().finite(),
  rawValue: z.union([z.string(), z.number()]),
})

export type NoteDetailSeriesPoint = z.infer<typeof noteDetailSeriesPointSchema>

export const noteDetailMetricsSchema = z.object({
  impressions: z.number().finite().optional(),
  views: z.number().finite().optional(),
  coverClickRate: z.number().finite().optional(),
  averageWatchSeconds: z.number().finite().optional(),
  completionRate: z.number().finite().optional(),
  exitRate2s: z.number().finite().optional(),
  followersGained: z.number().finite().optional(),
  impressionsFanShare: z.number().finite().optional(),
  viewsFanShare: z.number().finite().optional(),
  coverClickRateFanShare: z.number().finite().optional(),
  averageWatchSecondsFanShare: z.number().finite().optional(),
  completionRateFanShare: z.number().finite().optional(),
  exitRate2sFanShare: z.number().finite().optional(),
})

export type NoteDetailMetrics = z.infer<typeof noteDetailMetricsSchema>

// 明细表本身不带任何能对上笔记稳定 ID 的字段，sourceItemId 由用户在「检查数据」
// 步骤手动选择笔记后回填，解析阶段先留空，schema 在这里要求非空，
// 所以未选择笔记时 draft 里的空字符串只存在于前端 state，永远不会被提交。
export const noteDetailSchema = z.object({
  sourceItemId: z.string().min(1).max(500),
  metrics: noteDetailMetricsSchema,
  series: z.array(noteDetailSeriesPointSchema).max(5000),
})

export type NoteDetail = z.infer<typeof noteDetailSchema>

export const noteDetailSummarySchema = z.object({
  importId: z.string().min(1).max(500),
  importedAt: z.string().datetime(),
  metrics: noteDetailMetricsSchema,
})

export type NoteDetailSummary = z.infer<typeof noteDetailSummarySchema>

export const xhsImportResultSchema = z.object({
  id: z.string().min(1).max(500),
  fileName: z.string().min(1).max(500),
  fileSize: z.number().int().nonnegative().max(20 * 1024 * 1024),
  importedAt: z.string().datetime(),
  source: z.enum(['xiaohongshu-30-day', 'xiaohongshu-note-list', 'xiaohongshu-note-detail', 'generic-spreadsheet']),
  sheets: z.array(importedSheetSchema).min(1).max(100),
  metrics: z.object({
    impressions: z.number().finite().optional(),
    views: z.number().finite().optional(),
    coverClickRate: z.number().finite().optional(),
    averageWatchSeconds: z.number().finite().optional(),
    totalWatchSeconds: z.number().finite().optional(),
    completionRate: z.number().finite().optional(),
    likes: z.number().finite().optional(),
    comments: z.number().finite().optional(),
    favorites: z.number().finite().optional(),
    shares: z.number().finite().optional(),
    netFollowers: z.number().finite().optional(),
    newFollowers: z.number().finite().optional(),
    unfollows: z.number().finite().optional(),
    profileVisitors: z.number().finite().optional(),
    totalPosts: z.number().finite().optional(),
    videoPosts: z.number().finite().optional(),
    imagePosts: z.number().finite().optional(),
  }),
  trends: z.object({
    impressions: z.array(trendPointSchema).optional(),
    views: z.array(trendPointSchema).optional(),
    coverClickRate: z.array(trendPointSchema).optional(),
    averageWatchSeconds: z.array(trendPointSchema).optional(),
    totalWatchSeconds: z.array(trendPointSchema).optional(),
    completionRate: z.array(trendPointSchema).optional(),
    likes: z.array(trendPointSchema).optional(),
    comments: z.array(trendPointSchema).optional(),
    favorites: z.array(trendPointSchema).optional(),
    shares: z.array(trendPointSchema).optional(),
    netFollowers: z.array(trendPointSchema).optional(),
    newFollowers: z.array(trendPointSchema).optional(),
    unfollows: z.array(trendPointSchema).optional(),
    profileVisitors: z.array(trendPointSchema).optional(),
    totalPosts: z.array(trendPointSchema).optional(),
    videoPosts: z.array(trendPointSchema).optional(),
    imagePosts: z.array(trendPointSchema).optional(),
  }),
  totalRows: z.number().int().nonnegative(),
  dateRange: z.object({ start: z.string(), end: z.string() }).nullable(),
  warnings: z.array(z.string().max(1000)).max(100),
  contentItems: z.array(contentItemSchema).max(1000).default([]),
  storedFile: storedFileSchema.optional(),
  noteDetail: noteDetailSchema.optional(),
}).superRefine((data, ctx) => {
  if (data.source === 'xiaohongshu-note-detail' && !data.noteDetail) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '单篇数据明细缺少关联笔记', path: ['noteDetail'] })
  }
})

export type XhsImportResult = z.infer<typeof xhsImportResultSchema>

export const importSourceSchema = z.enum(['xiaohongshu-30-day', 'xiaohongshu-note-list', 'xiaohongshu-note-detail', 'generic-spreadsheet'])

export const importSummarySchema = z.object({
  id: z.string().min(1).max(500),
  fileName: z.string().min(1).max(500),
  fileSize: z.number().int().nonnegative().max(20 * 1024 * 1024),
  source: importSourceSchema,
  importedAt: z.string().datetime(),
  dateRange: z.object({ start: z.string(), end: z.string() }).nullable(),
  totalRows: z.number().int().nonnegative(),
  sheetCount: z.number().int().nonnegative(),
  warnings: z.array(z.string().max(1000)).max(100),
  fileArchived: z.boolean(),
})

export type ImportSummary = z.infer<typeof importSummarySchema>

export const importSummaryListSchema = z.array(importSummarySchema)

export const contentItemSnapshotSchema = z.object({
  importId: z.string().min(1).max(500),
  importedAt: z.string().datetime(),
  impressions: z.number().finite().nonnegative(),
  views: z.number().finite().nonnegative(),
  coverClickRate: z.number().finite().nonnegative(),
  likes: z.number().finite().nonnegative(),
  comments: z.number().finite().nonnegative(),
  favorites: z.number().finite().nonnegative(),
  shares: z.number().finite().nonnegative(),
  followersGained: z.number().finite().nonnegative(),
  averageWatchSeconds: z.number().finite().nonnegative(),
})

export type ContentItemSnapshot = z.infer<typeof contentItemSnapshotSchema>

export const contentItemSnapshotListSchema = z.array(contentItemSnapshotSchema)

// 发布后第 N 天的表现：从跨导入的快照里取落在「发布时间 + N 天」附近的值。
export const contentGrowthWindows = [7, 14, 30] as const

export type ContentGrowthWindow = typeof contentGrowthWindows[number]

export const contentGrowthValuesSchema = z.object({
  impressions: z.number().finite().nonnegative(),
  views: z.number().finite().nonnegative(),
  coverClickRate: z.number().finite().nonnegative(),
  likes: z.number().finite().nonnegative(),
  comments: z.number().finite().nonnegative(),
  favorites: z.number().finite().nonnegative(),
  shares: z.number().finite().nonnegative(),
  followersGained: z.number().finite().nonnegative(),
})

export type ContentGrowthValues = z.infer<typeof contentGrowthValuesSchema>

// ok：有快照覆盖到这一天（estimated 表示由前后两次快照插值得到）；
// pending：截至当前导入，笔记还没发布满 N 天；
// missing：已满 N 天，但那几天前后没有导入过数据，无法还原。
export const contentGrowthMilestoneSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), estimated: z.boolean(), values: contentGrowthValuesSchema }),
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('missing') }),
])

export type ContentGrowthMilestone = z.infer<typeof contentGrowthMilestoneSchema>

export const contentItemGrowthSchema = z.object({
  id: z.string().min(1).max(500),
  milestones: z.object({
    7: contentGrowthMilestoneSchema,
    14: contentGrowthMilestoneSchema,
    30: contentGrowthMilestoneSchema,
  }),
})

export type ContentItemGrowth = z.infer<typeof contentItemGrowthSchema>

export const contentItemGrowthListSchema = z.array(contentItemGrowthSchema)

// 笔记没有原始 ID，用「首次发布时间 + 标题归一化后的 SHA-256 前缀」构造稳定 ID，
// 前端解析和 API 回填共用这一份实现，避免两处算法漂移。
// 小红书不同批次导出的秒级精度不一致（有的导出秒数一律为 00，有的带真实秒数），
// 同一篇笔记两次导出的 publishedAt 可能差几十秒，因此截断到分钟参与哈希；
// 必须是截断（slice）而非四舍五入，否则 xx:xx:49 会进位到下一分钟，反而对不上 xx:xx:00。
export async function buildContentItemId(publishedAt: string, title: string): Promise<string> {
  const normalizedTitle = title.trim().replace(/\s+/g, ' ')
  const minute = new Date(publishedAt).toISOString().slice(0, 16)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizedTitle))
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${minute}-${hex.slice(0, 12)}`
}

export const xhsReportSchema = z.enum(['account-30-day', 'note-list', 'note-detail'])

export type XhsReport = z.infer<typeof xhsReportSchema>

export const xhsSyncFileResultSchema = z.object({
  report: xhsReportSchema,
  fileName: z.string().max(500),
  outcome: z.enum(['imported', 'unchanged', 'failed']),
  importId: z.string().max(500).nullable(),
  error: z.string().max(1000).nullable(),
})

export type XhsSyncFileResult = z.infer<typeof xhsSyncFileResultSchema>

export const xhsSyncRunSchema = z.object({
  id: z.string(),
  trigger: z.enum(['schedule', 'manual', 'note']),
  status: z.enum(['running', 'succeeded', 'partial', 'failed']),
  files: z.array(xhsSyncFileResultSchema),
  error: z.string().nullable(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
})

export type XhsSyncRun = z.infer<typeof xhsSyncRunSchema>

export const xhsConnectionSchema = z.object({
  status: z.enum(['disconnected', 'active', 'needs_login', 'needs_attention']),
  nickname: z.string().nullable(),
  statusReason: z.string().nullable(),
  connectedAt: z.string().datetime().nullable(),
  syncEnabled: z.boolean(),
  nextRunAt: z.string().datetime().nullable(),
  recentRuns: z.array(xhsSyncRunSchema),
})

export type XhsConnection = z.infer<typeof xhsConnectionSchema>

export const xhsLoginAttemptSchema = z.object({
  id: z.string().min(1).max(200),
  status: z.enum(['pending', 'scanned', 'confirmed', 'expired', 'failed']),
  qrDataUrl: z.string().startsWith('data:image/').max(500_000).nullable(),
  error: z.string().max(1000).nullable(),
})

export type XhsLoginAttempt = z.infer<typeof xhsLoginAttemptSchema>

// 单用户应用，设置是单例（固定 id=1），主题/字号是纯前端展示偏好，webhook 是数据波动通知配置。
export const fontScaleSchema = z.enum(['sm', 'md', 'lg', 'xl'])
export type FontScale = z.infer<typeof fontScaleSchema>

// 整套视觉主题（背景/卡片/边框/文字分层/强调色），而不是单个主题色。
// redscope 是历史默认（暖灰 + 珊瑚红），其余主题的令牌定义见 apps/web/app/globals.css 的 [data-theme] 块。
export const themeSchema = z.enum(['redscope', 'notion', 'codex', 'vscode', 'anthropic', 'comet'])
export type Theme = z.infer<typeof themeSchema>

export const webhookTypeSchema = z.enum(['bark'])
export type WebhookType = z.infer<typeof webhookTypeSchema>

export const appSettingsSchema = z.object({
  theme: themeSchema,
  fontScale: fontScaleSchema,
  webhookEnabled: z.boolean(),
  webhookType: webhookTypeSchema,
  webhookUrl: z.string().url().max(2000).nullable(),
  fluctuationThresholdPercent: z.number().int().min(5).max(1000),
  updatedAt: z.string().datetime(),
})
export type AppSettings = z.infer<typeof appSettingsSchema>

export const appSettingsUpdateSchema = z.object({
  theme: themeSchema.optional(),
  fontScale: fontScaleSchema.optional(),
  webhookEnabled: z.boolean().optional(),
  webhookType: webhookTypeSchema.optional(),
  webhookUrl: z.string().url().max(2000).nullable().optional(),
  fluctuationThresholdPercent: z.number().int().min(5).max(1000).optional(),
})
export type AppSettingsUpdate = z.infer<typeof appSettingsUpdateSchema>

// 账号画像：单例，由运营手填，注入到 AI 诊断和对话助手的上下文里。
// 内容支柱同时作为 AI 打标签的固定标签体系，避免每篇笔记临时起名导致无法跨篇归类。
export const accountGoalSchema = z.enum(['followers', 'engagement', 'conversion', 'brand'])
export type AccountGoal = z.infer<typeof accountGoalSchema>

export const accountGoalLabels: Record<AccountGoal, string> = {
  followers: '涨粉',
  engagement: '互动与种草',
  conversion: '引流转化',
  brand: '品牌曝光',
}

export const contentPillarSchema = z.string().trim().min(1).max(12)

const accountProfileFields = {
  positioning: z.string().trim().max(200),
  audience: z.string().trim().max(200),
  goal: accountGoalSchema.nullable(),
  stage: z.string().trim().max(100),
  contentPillars: z.array(contentPillarSchema).max(6),
  persona: z.string().trim().max(200),
  avoid: z.string().trim().max(300),
  benchmarkAccounts: z.string().trim().max(300),
}

export const accountProfileSchema = z.object({
  ...accountProfileFields,
  updatedAt: z.string().datetime().nullable(),
})
export type AccountProfile = z.infer<typeof accountProfileSchema>

export const accountProfileUpdateSchema = z.object(accountProfileFields).partial().strict()
  .refine((update) => !update.contentPillars || new Set(update.contentPillars).size === update.contentPillars.length, { message: '内容支柱不能重复', path: ['contentPillars'] })
export type AccountProfileUpdate = z.infer<typeof accountProfileUpdateSchema>

export * from './content-studio.ts'
export * from './topics.ts'
export * from './published.ts'
export * from './feeds.ts'
