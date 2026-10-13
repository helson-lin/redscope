import { z } from 'zod'

const imageUrl = z.string().max(8192).url().refine((value) => {
  const url = new URL(value)
  return url.protocol === 'https:' && url.hostname === 'pbs.twimg.com' && !url.username && !url.password && (!url.port || url.port === '443') && url.pathname.startsWith('/media/')
}, '仅支持 X 原图地址（https://pbs.twimg.com/media/…）')

export const studioImageUrlSchema = imageUrl

export const studioRequestSchema = z.object({
  url: z.string().trim().min(1).max(500),
  text: z.string().trim().max(12000).default(''),
  images: z.array(imageUrl).max(4).default([]),
  direction: z.string().trim().max(500).default(''),
})

export const tweetSourceSchema = z.object({
  url: z.string().url().regex(/^https:\/\/x\.com\/(?:[A-Za-z0-9_]{1,50}|i\/web)\/status\/\d{1,25}$/),
  id: z.string().regex(/^\d{1,25}$/),
  author: z.string().max(200),
  text: z.string().trim().max(16000),
  images: z.array(imageUrl).max(4),
  mode: z.enum(['public', 'api', 'manual']),
  warnings: z.array(z.string().max(500)).max(10),
}).refine((source) => Boolean(source.text || source.images.length), {
  message: '推文需要包含正文或图片', path: ['text'],
})

export const studioCopySchema = z.object({
  summary: z.string().trim().min(1).max(1000),
  imageAnalysis: z.array(z.string().trim().min(1).max(500)).max(4),
  title: z.string().trim().min(1).max(20),
  body: z.string().trim().min(1).max(800),
  tags: z.array(z.string().trim().regex(/^[\p{L}\p{N}_]{1,15}$/u)).min(1).max(5),
})

// Analysis and editable drafts have no platform length limit. Keep the complete
// model result for review; enforce publication limits when exporting the note.
export const studioDraftCopySchema = studioCopySchema.extend({
  summary: z.string().trim().min(1).max(8000),
  imageAnalysis: z.array(z.string().trim().min(1).max(4000)).max(4),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(8000),
  tags: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
})

export const studioPublicationCopySchema = studioCopySchema.pick({
  title: true, body: true, tags: true,
})

export const studioDraftSchema = z.object({
  source: tweetSourceSchema,
  copy: studioDraftCopySchema,
  imageMode: z.enum(['vision', 'text-only']),
  generatedAt: z.string().datetime(),
})

export type StudioRequest = z.infer<typeof studioRequestSchema>
export type TweetSource = z.infer<typeof tweetSourceSchema>
export type StudioCopy = z.infer<typeof studioCopySchema>
export type StudioDraft = z.infer<typeof studioDraftSchema>
