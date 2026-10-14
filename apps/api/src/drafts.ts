import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { studioStoredDraftSchema, type StudioDraftSummary, type StudioStoredDraft } from '@redscope/contracts'
import { z } from 'zod'

export type DraftStore = {
  saveContent: (draft: StudioStoredDraft) => Promise<StudioDraftSummary>
  listSummaries: () => Promise<StudioDraftSummary[]>
  getContent: (id: string) => Promise<unknown | null>
  deleteDraft: (id: string) => Promise<'deleted' | 'linked' | 'missing'>
}

const idSchema = z.string().uuid()
const saveBodySchema = z.object({ draft: studioStoredDraftSchema }).strict()

/**
 * 创建草稿箱路由：GET / 列表、GET /:id 读取完整草稿、PUT /:id 保存草稿（自动保存）、DELETE /:id 删除。
 * @param store 数据访问函数（生产环境传入 db.ts 的实现，测试可传入内存实现）。
 * @returns Hono 子应用。
 * @remarks 请求体上限 512 KB；保存时请求体里的 draft.id 必须与路径一致；已关联发布笔记的草稿不能删除（409）；
 * 保存的内容读取时重新校验，格式不符（例如来自旧版本）返回 422。非 UUID 的 id 返回 404。
 */
export function createDraftRoutes(store: DraftStore) {
  return new Hono()
    .use('*', bodyLimit({ maxSize: 512 * 1024, onError: (context) => context.json({ error: '草稿内容超过 512 KB' }, 413) }))
    .get('/', async (context) => context.json({ data: await store.listSummaries() }))
    .get('/:id', async (context) => {
      const id = context.req.param('id')
      const content = idSchema.safeParse(id).success ? await store.getContent(id) : null
      if (content === null) return context.json({ error: '没有找到这篇草稿的内容' }, 404)
      const parsed = studioStoredDraftSchema.safeParse(content)
      if (!parsed.success) return context.json({ error: '草稿内容格式已不兼容，无法打开' }, 422)
      return context.json({ data: parsed.data })
    })
    .put('/:id', async (context) => {
      const id = context.req.param('id')
      if (!idSchema.safeParse(id).success) return context.json({ error: '未找到对应草稿' }, 404)
      const parsed = saveBodySchema.safeParse(await context.req.json().catch(() => null))
      if (!parsed.success) return context.json({ error: '草稿格式不正确', details: parsed.error.flatten() }, 400)
      if (parsed.data.draft.id !== id) return context.json({ error: '草稿 id 与路径不一致' }, 400)
      return context.json({ data: await store.saveContent(parsed.data.draft) })
    })
    .delete('/:id', async (context) => {
      const id = context.req.param('id')
      const result = idSchema.safeParse(id).success ? await store.deleteDraft(id) : 'missing'
      if (result === 'linked') return context.json({ error: '这篇草稿已关联发布的笔记，请先在发布追踪里取消关联再删除' }, 409)
      if (result === 'missing') return context.json({ error: '未找到对应草稿' }, 404)
      return context.body(null, 204)
    })
}
