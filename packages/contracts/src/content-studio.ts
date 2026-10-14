import { z } from 'zod'

const imageUrl = z.string().max(8192).url().refine((value) => {
  const url = new URL(value)
  return url.protocol === 'https:' && url.hostname === 'pbs.twimg.com' && !url.username && !url.password && (!url.port || url.port === '443') && url.pathname.startsWith('/media/')
}, '仅支持 X 原图地址（https://pbs.twimg.com/media/…）')

export const studioImageUrlSchema = imageUrl

// GitHub 仓库里的图片（README 截图等），只接受直接返回图片的两个域名，并且必须是位图格式（不含 SVG）。
const githubImageUrl = z.string().max(2000).url().refine((value) => {
  const url = new URL(value)
  return url.protocol === 'https:' && ['raw.githubusercontent.com', 'user-images.githubusercontent.com'].includes(url.hostname)
    && !url.username && !url.password && (!url.port || url.port === '443') && /\.(png|jpe?g|gif|webp)$/i.test(url.pathname)
}, '仅支持 GitHub 仓库中的 PNG、JPEG、GIF 或 WebP 图片')

export const studioGithubImageUrlSchema = githubImageUrl
/** 可以通过 /api/studio/image 代理读取的远程图片：X 原图或 GitHub 仓库图片。 */
export const studioRemoteImageUrlSchema = z.union([imageUrl, githubImageUrl])

/** 卡片与封面的配图：上传到对象存储的截图（asset），或素材自带的远程图片（remote）。 */
export const studioCardImageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('asset'), id: z.string().uuid() }),
  z.object({ kind: z.literal('remote'), url: studioRemoteImageUrlSchema }),
])
export type StudioCardImage = z.infer<typeof studioCardImageSchema>

// 素材来源：X 推文、GitHub 仓库/Release、公开网页文章、手动粘贴的文本，以及选题库里的选题。只有 X 推文支持原图。
// 选题不是事实来源：按选题生成时由模型用通用知识写完整内容，并列出发布前需要核对的说法；
// 只有必须由用户本人提供的信息（亲身经历、账号数据）才写成【待补充：…】占位，填完才能导出。
export const studioSourceKindSchema = z.enum(['x', 'github', 'web', 'text', 'topic'])
export type StudioSourceKind = z.infer<typeof studioSourceKindSchema>

export const studioSourceKindLabels: Record<StudioSourceKind, string> = {
  x: 'X 推文',
  github: 'GitHub',
  web: '网页文章',
  text: '粘贴文本',
  topic: '选题',
}

/** 按选题生成的草稿中，需要用户补充真实信息的占位符，例如「【待补充：价格】」。 */
export const studioPlaceholderPattern = /【待补充[：:][^】]*】/g

export const studioRequestSchema = z.object({
  kind: studioSourceKindSchema.default('x'),
  // text 与 topic 类型可以不填链接（仅作来源标注）；其余类型必填，格式由服务端按类型校验。
  url: z.string().trim().max(500).default(''),
  text: z.string().trim().max(12000).default(''),
  images: z.array(imageUrl).max(4).default([]),
  direction: z.string().trim().max(500).default(''),
  // 素材是账号主人自己的作品（自己的项目、文章、推文）：用第一人称写，导出时不加来源署名。
  ownWork: z.boolean().default(false),
}).superRefine((request, context) => {
  if (request.kind !== 'text' && request.kind !== 'topic' && !request.url) context.addIssue({ code: 'custom', message: '请填写素材链接', path: ['url'] })
  if (request.kind === 'text' && !request.text) context.addIssue({ code: 'custom', message: '请粘贴素材正文', path: ['text'] })
  if (request.kind === 'topic' && !request.text) context.addIssue({ code: 'custom', message: '请填写选题说明', path: ['text'] })
  if (request.kind !== 'x' && request.images.length) context.addIssue({ code: 'custom', message: '只有 X 推文支持原图', path: ['images'] })
})

const tweetUrlPattern = /^https:\/\/x\.com\/(?:[A-Za-z0-9_]{1,50}|i\/web)\/status\/\d{1,25}$/

// 旧版草稿没有 kind 字段，一律视为 X 推文，保证浏览器里保存的草稿仍能恢复。
export const studioSourceSchema = z.object({
  kind: studioSourceKindSchema.default('x'),
  // text 类型未提供链接时为空字符串
  url: z.union([z.literal(''), z.string().url().max(500)]),
  id: z.string().regex(/^[A-Za-z0-9._-]{1,200}$/),
  title: z.string().max(300).default(''),
  author: z.string().max(200),
  text: z.string().trim().max(16000),
  images: z.array(imageUrl).max(4),
  /** 可以放进卡片的素材图片（目前来自 GitHub README），不作为发布参考图导出。 */
  cardImages: z.array(githubImageUrl).max(8).default([]),
  /** 按选题创作时检索到的参考资料（标题与链接），供核对与标注出处。 */
  references: z.array(z.object({ title: z.string().max(300), url: z.string().url().max(2000) })).max(10).default([]),
  mode: z.enum(['public', 'api', 'manual']),
  warnings: z.array(z.string().max(500)).max(10),
  ownWork: z.boolean().default(false),
}).superRefine((source, context) => {
  if (!source.text && !source.images.length) context.addIssue({ code: 'custom', message: '素材需要包含正文或图片', path: ['text'] })
  if (source.kind === 'x' && (!tweetUrlPattern.test(source.url) || !/^\d{1,25}$/.test(source.id))) context.addIssue({ code: 'custom', message: 'X 推文链接格式不正确', path: ['url'] })
  if (source.kind !== 'x' && source.images.length) context.addIssue({ code: 'custom', message: '只有 X 推文支持原图', path: ['images'] })
  if (source.kind !== 'text' && source.kind !== 'topic' && !source.url) context.addIssue({ code: 'custom', message: '缺少来源链接', path: ['url'] })
})

/** @deprecated 使用 studioSourceSchema；保留旧名以兼容已有引用。 */
export const tweetSourceSchema = studioSourceSchema

export const studioCopySchema = z.object({
  summary: z.string().trim().min(1).max(1000),
  imageAnalysis: z.array(z.string().trim().min(1).max(500)).max(4),
  title: z.string().trim().min(1).max(20),
  body: z.string().trim().min(1).max(800),
  tags: z.array(z.string().trim().regex(/^[\p{L}\p{N}_]{1,15}$/u)).min(1).max(5),
  /** 按选题用通用知识写作时，正文里发布前需要核对的具体说法；其他素材类型为空。 */
  factChecks: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
})

// Analysis and editable drafts have no platform length limit. Keep the complete
// model result for review; enforce publication limits when exporting the note.
export const studioDraftCopySchema = studioCopySchema.extend({
  summary: z.string().trim().min(1).max(8000),
  imageAnalysis: z.array(z.string().trim().min(1).max(4000)).max(4),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(8000),
  tags: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
  factChecks: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
})

export const studioPublicationCopySchema = studioCopySchema.pick({
  title: true, body: true, tags: true,
})

// 封面与信息卡：模型只写文字，画面由前端模板渲染成 3:4 图片，导出时排在参考图之前。
export const studioCoverSchema = z.object({
  title: z.string().trim().min(1).max(24),
  subtitle: z.string().trim().max(40).default(''),
  image: studioCardImageSchema.nullable().default(null),
})

export const studioCardSchema = z.object({
  heading: z.string().trim().min(1).max(16),
  points: z.array(z.string().trim().min(1).max(60)).min(1).max(5),
  image: studioCardImageSchema.nullable().default(null),
})

export const studioCardsSchema = z.object({
  cover: studioCoverSchema,
  cards: z.array(studioCardSchema).min(2).max(6),
})

export const studioCardThemeSchema = z.enum(['paper', 'ink', 'mint'])

export const studioCardsRequestSchema = z.object({
  kind: studioSourceKindSchema.default('x'),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(8000),
  tags: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  ownWork: z.boolean().default(false),
})

export const studioDraftSchema = z.object({
  source: studioSourceSchema,
  copy: studioDraftCopySchema,
  imageMode: z.enum(['vision', 'text-only']),
  generatedAt: z.string().datetime(),
  // 旧草稿没有这两个字段，默认无卡片、使用 paper 模板
  cards: studioCardsSchema.nullable().default(null),
  cardTheme: studioCardThemeSchema.default('paper'),
  // 导出或复制文案时分配，用于在服务端记录草稿并关联发布后的笔记；旧草稿没有，首次导出时补上
  id: z.string().uuid().optional(),
  // 从选题库进入内容工坊时记录，关联到笔记后选题自动标记为已发布
  topicId: z.string().uuid().nullable().default(null),
})

export type StudioRequest = z.infer<typeof studioRequestSchema>
export type StudioSource = z.infer<typeof studioSourceSchema>
/** @deprecated 使用 StudioSource。 */
export type TweetSource = StudioSource
export type StudioCopy = z.infer<typeof studioCopySchema>
export type StudioDraft = z.infer<typeof studioDraftSchema>

// 草稿箱保存的草稿：编辑过程中卡片文字可能暂时超长或为空，保存时放宽卡片限制，导出时再按 studioCardsSchema 严格校验。
const storedCardsSchema = z.object({
  cover: z.object({ title: z.string().max(500), subtitle: z.string().max(500).default(''), image: studioCardImageSchema.nullable().default(null) }),
  cards: z.array(z.object({ heading: z.string().max(500), points: z.array(z.string().max(2000)).max(20), image: studioCardImageSchema.nullable().default(null) })).max(12),
})

export const studioStoredDraftSchema = studioDraftSchema.extend({
  id: z.string().uuid(),
  cards: storedCardsSchema.nullable().default(null),
})
export type StudioStoredDraft = z.infer<typeof studioStoredDraftSchema>
export type StudioCover = z.infer<typeof studioCoverSchema>
export type StudioCard = z.infer<typeof studioCardSchema>
export type StudioCards = z.infer<typeof studioCardsSchema>
export type StudioCardTheme = z.infer<typeof studioCardThemeSchema>
export type StudioCardsRequest = z.infer<typeof studioCardsRequestSchema>
