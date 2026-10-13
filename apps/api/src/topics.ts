import { Hono } from 'hono'
import { topicCreateSchema, topicStatusSchema, topicUpdateSchema, type AccountProfile, type Topic, type TopicCreate, type TopicStatus, type TopicUpdate } from '@redscope/contracts'
import { z } from 'zod'

export type TopicStore = {
  listTopics: (status?: TopicStatus) => Promise<Topic[]>
  createTopic: (input: TopicCreate) => Promise<{ topic: Topic; created: boolean }>
  updateTopic: (id: string, update: TopicUpdate) => Promise<Topic | null>
  deleteTopic: (id: string) => Promise<boolean>
  getAccountProfile: () => Promise<AccountProfile>
}

const idSchema = z.string().uuid()

async function unknownPillar(store: TopicStore, pillar: string | null | undefined) {
  if (!pillar) return false
  const pillars = await store.getAccountProfile().then((profile) => profile.contentPillars).catch(() => [] as string[])
  return !pillars.includes(pillar)
}

/**
 * 创建选题库路由：GET / 列表（可选 ?status=），POST / 新建（重名时返回已有选题，created=false），
 * PATCH /:id 部分更新，DELETE /:id 删除。
 * @param store 数据访问函数（生产环境传入 db.ts 的实现，测试可传入内存实现）。
 * @returns Hono 子应用。
 * @remarks 选题的 pillar 必须是账号画像中已有的内容支柱，否则返回 400；非 UUID 的 id 直接返回 404。
 */
export function createTopicRoutes(store: TopicStore) {
  return new Hono()
    .get('/', async (context) => {
      const status = context.req.query('status')
      if (status === undefined) return context.json({ data: await store.listTopics() })
      const parsed = topicStatusSchema.safeParse(status)
      if (!parsed.success) return context.json({ error: '选题状态不正确' }, 400)
      return context.json({ data: await store.listTopics(parsed.data) })
    })
    .post('/', async (context) => {
      const parsed = topicCreateSchema.safeParse(await context.req.json().catch(() => null))
      if (!parsed.success) return context.json({ error: '选题格式不正确', details: parsed.error.flatten() }, 400)
      if (await unknownPillar(store, parsed.data.pillar)) return context.json({ error: '内容支柱不存在，请先在账号画像中添加' }, 400)
      const { topic, created } = await store.createTopic(parsed.data)
      return context.json({ data: topic, created }, created ? 201 : 200)
    })
    .patch('/:id', async (context) => {
      const id = context.req.param('id')
      if (!idSchema.safeParse(id).success) return context.json({ error: '未找到对应选题' }, 404)
      const parsed = topicUpdateSchema.safeParse(await context.req.json().catch(() => null))
      if (!parsed.success) return context.json({ error: '选题格式不正确', details: parsed.error.flatten() }, 400)
      if (await unknownPillar(store, parsed.data.pillar)) return context.json({ error: '内容支柱不存在，请先在账号画像中添加' }, 400)
      try {
        const topic = await store.updateTopic(id, parsed.data)
        if (!topic) return context.json({ error: '未找到对应选题' }, 404)
        return context.json({ data: topic })
      } catch (error) {
        if (error instanceof Error && error.message === '已存在同名选题') return context.json({ error: error.message }, 409)
        throw error
      }
    })
    .delete('/:id', async (context) => {
      const id = context.req.param('id')
      if (!idSchema.safeParse(id).success || !(await store.deleteTopic(id))) return context.json({ error: '未找到对应选题' }, 404)
      return context.body(null, 204)
    })
}
