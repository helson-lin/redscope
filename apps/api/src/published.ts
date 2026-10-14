import { Hono } from 'hono'
import { draftLinkRequestSchema, studioDraftRecordInputSchema, type DraftLinkMethod, type PublishedNote, type StudioDraftRecord, type StudioDraftRecordInput, type TrackedDraft } from '@redscope/contracts'
import { z } from 'zod'
import { buildAccountBenchmark, type BenchmarkItem } from './content-benchmark.ts'
import { matchDraftsToNotes } from './draft-matching.ts'

export type PublishedStore = {
  listRecords: () => Promise<StudioDraftRecord[]>
  saveRecord: (input: StudioDraftRecordInput) => Promise<StudioDraftRecord>
  linkRecord: (id: string, link: { sourceItemId: string; method: DraftLinkMethod; score: number | null; status: 'linked' | 'suggested' }) => Promise<StudioDraftRecord | null>
  rejectSuggestion: (id: string) => Promise<StudioDraftRecord | null>
  unlinkRecord: (id: string) => Promise<StudioDraftRecord | null>
  /** 最新一次笔记列表导入中的笔记。 */
  latestNotes: () => Promise<BenchmarkItem[]>
  /** 把选题标记为已发布（已放弃或已发布的选题保持不变）。 */
  markTopicPublished: (topicId: string) => Promise<void>
}

/**
 * 把草稿记录和最新笔记列表合并成带表现数据的追踪列表。
 * @param records 草稿记录。
 * @param notes 最新笔记列表，用于查找关联笔记并计算同类分位。
 * @param now 参考时间，用于计算发布天数。
 * @returns 与 records 顺序一致；linked 或 suggested 且笔记在列表中时附带 note，否则 note 为 null。
 */
export function trackDrafts(records: StudioDraftRecord[], notes: BenchmarkItem[], now: Date): TrackedDraft[] {
  const ranks = new Map(buildAccountBenchmark(notes, now).items.map((item) => [item.id, item]))
  const byId = new Map(notes.map((note) => [note.id, note]))
  return records.map((record) => {
    const item = record.sourceItemId ? byId.get(record.sourceItemId) : undefined
    const rank = item ? ranks.get(item.id) : undefined
    const note: PublishedNote | null = item && rank ? {
      sourceItemId: item.id,
      title: item.title,
      publishedAt: item.publishedAt,
      ageDays: rank.ageDays,
      views: item.views,
      likes: item.likes,
      comments: item.comments,
      favorites: item.favorites,
      shares: item.shares,
      followersGained: item.followersGained,
      engagementRate: rank.engagementRate,
      viewsPercentile: rank.viewsPercentile,
      engagementPercentile: rank.engagementPercentile,
    } : null
    return { ...record, note }
  })
}

/**
 * 为已导出、待关联的草稿匹配笔记：标题规范化后一致的直接关联（并把来源选题标记为已发布），相似的标记为待确认。
 * @param store 数据访问函数。
 * @param notes 可选的候选笔记；不传时读取最新笔记列表。
 * @returns 本次新关联与新建议的数量。
 * @throws store 读取失败时抛出原始错误；单篇写入失败（如笔记已被占用）只记录日志并跳过。
 */
export async function runDraftMatching(store: PublishedStore, notes?: BenchmarkItem[]): Promise<{ linked: number; suggested: number }> {
  const [records, candidates] = await Promise.all([store.listRecords(), notes ? Promise.resolve(notes) : store.latestNotes()])
  const taken = new Set(records.map((record) => record.sourceItemId).filter((id): id is string => Boolean(id)))
  // 只有导出过的草稿才可能已经发布；仍在草稿箱里编辑的不参与匹配
  const pending = records.flatMap((record) => record.status === 'pending' && record.exportedAt ? [{ ...record, exportedAt: record.exportedAt }] : [])
  const matches = matchDraftsToNotes(pending, candidates.map((note) => ({ id: note.id, title: note.title, publishedAt: note.publishedAt })), taken)
  const result = { linked: 0, suggested: 0 }
  for (const match of matches) {
    const status = match.method === 'exact' ? 'linked' : 'suggested'
    try {
      const saved = await store.linkRecord(match.draftId, { sourceItemId: match.sourceItemId, method: match.method, score: match.score, status })
      if (!saved) continue
      if (status === 'linked') {
        result.linked += 1
        if (saved.topicId) await store.markTopicPublished(saved.topicId).catch((error) => console.error('选题状态更新失败', error))
      } else result.suggested += 1
    } catch (error) {
      console.error('草稿关联失败', match, error)
    }
  }
  return result
}

const idSchema = z.string().uuid()

/**
 * 创建发布追踪路由：GET / 已导出草稿的列表（附表现数据）、POST / 记录草稿、POST /match 立即匹配、
 * POST /:id/link 确认建议或手动关联、POST /:id/reject 否决建议、POST /:id/unlink 取消关联。
 * @param store 数据访问函数。
 * @param now 返回当前时间的函数，便于测试。
 * @returns Hono 子应用。
 * @remarks 手动关联只接受最新笔记列表中的笔记；关联成功时把来源选题标记为已发布。非 UUID 的 id 返回 404。
 */
export function createPublishedRoutes(store: PublishedStore, now: () => Date = () => new Date()) {
  return new Hono()
    .get('/', async (context) => {
      const [records, notes] = await Promise.all([store.listRecords(), store.latestNotes()])
      return context.json({ data: trackDrafts(records.filter((record) => record.exportedAt), notes, now()) })
    })
    .post('/', async (context) => {
      const parsed = studioDraftRecordInputSchema.safeParse(await context.req.json().catch(() => null))
      if (!parsed.success) return context.json({ error: '草稿记录格式不正确', details: parsed.error.flatten() }, 400)
      return context.json({ data: await store.saveRecord(parsed.data) })
    })
    .post('/match', async (context) => context.json({ data: await runDraftMatching(store) }))
    .post('/:id/link', async (context) => {
      const id = context.req.param('id')
      if (!idSchema.safeParse(id).success) return context.json({ error: '未找到对应草稿' }, 404)
      const parsed = draftLinkRequestSchema.safeParse(await context.req.json().catch(() => null))
      if (!parsed.success) return context.json({ error: '请选择要关联的笔记' }, 400)
      const [records, notes] = await Promise.all([store.listRecords(), store.latestNotes()])
      const record = records.find((item) => item.id === id)
      if (!record) return context.json({ error: '未找到对应草稿' }, 404)
      if (!notes.some((note) => note.id === parsed.data.sourceItemId)) return context.json({ error: '没有在最新的笔记列表中找到这篇笔记' }, 400)
      const confirming = record.status === 'suggested' && record.sourceItemId === parsed.data.sourceItemId
      try {
        const saved = await store.linkRecord(id, { sourceItemId: parsed.data.sourceItemId, method: confirming ? (record.linkMethod ?? 'similar') : 'manual', score: confirming ? record.linkScore : null, status: 'linked' })
        if (!saved) return context.json({ error: '未找到对应草稿' }, 404)
        if (saved.topicId) await store.markTopicPublished(saved.topicId).catch((error) => console.error('选题状态更新失败', error))
        return context.json({ data: saved })
      } catch (error) {
        if (error instanceof Error && error.message === '这篇笔记已关联到其他草稿') return context.json({ error: error.message }, 409)
        throw error
      }
    })
    .post('/:id/reject', async (context) => {
      const id = context.req.param('id')
      const saved = idSchema.safeParse(id).success ? await store.rejectSuggestion(id) : null
      if (!saved) return context.json({ error: '没有待确认的关联建议' }, 404)
      return context.json({ data: saved })
    })
    .post('/:id/unlink', async (context) => {
      const id = context.req.param('id')
      const saved = idSchema.safeParse(id).success ? await store.unlinkRecord(id) : null
      if (!saved) return context.json({ error: '未找到对应草稿' }, 404)
      return context.json({ data: saved })
    })
}
