import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import type { AccountProfile, Topic } from '@redscope/contracts'
import { createTopicRoutes, type TopicStore } from './topics.ts'

const profile: AccountProfile = {
  positioning: '', audience: '', goal: null, stage: '', contentPillars: ['工具测评'], persona: '', avoid: '', benchmarkAccounts: '', updatedAt: null,
}

function memoryStore(overrides: Partial<TopicStore> = {}): TopicStore & { topics: Topic[] } {
  const topics: Topic[] = []
  return {
    topics,
    listTopics: async (status) => topics.filter((topic) => !status || topic.status === status),
    createTopic: async (input) => {
      const existing = topics.find((topic) => topic.title === input.title && topic.status !== 'dropped')
      if (existing) return { topic: existing, created: false }
      const now = new Date().toISOString()
      const topic: Topic = { id: randomUUID(), ...input, note: '', status: 'idea', createdAt: now, updatedAt: now }
      topics.push(topic)
      return { topic, created: true }
    },
    updateTopic: async (id, update) => {
      const index = topics.findIndex((topic) => topic.id === id)
      if (index < 0) return null
      topics[index] = { ...topics[index], ...update }
      return topics[index]
    },
    deleteTopic: async (id) => {
      const index = topics.findIndex((topic) => topic.id === id)
      if (index >= 0) topics.splice(index, 1)
      return index >= 0
    },
    getAccountProfile: async () => profile,
    ...overrides,
  }
}

const json = (body: unknown, method = 'POST') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

test('creates topics with defaults and returns the existing topic for duplicates', async () => {
  const store = memoryStore()
  const routes = createTopicRoutes(store)
  const first = await routes.request('/', json({ title: '实测 3 款 AI 选题工具', pillar: '工具测评', source: 'diagnosis', sourceItemId: 'n1', sourceItemTitle: '笔记' }))
  assert.equal(first.status, 201)
  const created = await first.json() as { data: Topic; created: boolean }
  assert.deepEqual([created.created, created.data.status, created.data.angle], [true, 'idea', ''])

  const again = await routes.request('/', json({ title: '实测 3 款 AI 选题工具' }))
  assert.equal(again.status, 200)
  assert.equal(((await again.json()) as { created: boolean }).created, false)
  assert.equal(store.topics.length, 1)
})

test('rejects invalid bodies and pillars outside the account profile', async () => {
  const routes = createTopicRoutes(memoryStore())
  assert.equal((await routes.request('/', json({ title: '' }))).status, 400)
  assert.equal((await routes.request('/', json({ title: 'x', unknown: 1 }))).status, 400)
  const response = await routes.request('/', json({ title: 'x', pillar: '杂谈' }))
  assert.equal(response.status, 400)
  assert.match(((await response.json()) as { error: string }).error, /内容支柱不存在/)
  const offline = createTopicRoutes(memoryStore({ getAccountProfile: async () => { throw new Error('db down') } }))
  assert.equal((await offline.request('/', json({ title: 'x', pillar: '工具测评' }))).status, 400)
})

test('lists, filters, updates and deletes topics', async () => {
  const store = memoryStore()
  const routes = createTopicRoutes(store)
  const { data } = await (await routes.request('/', json({ title: '工作流拆解' }))).json() as { data: Topic }

  const updated = await routes.request(`/${data.id}`, json({ status: 'drafting', note: '先找素材' }, 'PATCH'))
  assert.equal(((await updated.json()) as { data: Topic }).data.status, 'drafting')
  assert.equal(((await (await routes.request('/?status=drafting')).json()) as { data: Topic[] }).data.length, 1)
  assert.equal(((await (await routes.request('/?status=idea')).json()) as { data: Topic[] }).data.length, 0)
  assert.equal(((await (await routes.request('/')).json()) as { data: Topic[] }).data.length, 1)
  assert.equal((await routes.request('/?status=bogus')).status, 400)
  assert.equal((await routes.request(`/${data.id}`, json({ pillar: '杂谈' }, 'PATCH'))).status, 400)
  assert.equal((await routes.request(`/${data.id}`, json({ status: 'bogus' }, 'PATCH'))).status, 400)

  assert.equal((await routes.request(`/${data.id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await routes.request(`/${data.id}`, { method: 'DELETE' })).status, 404)
  assert.equal((await routes.request(`/${data.id}`, json({ status: 'idea' }, 'PATCH'))).status, 404)
  assert.equal((await routes.request('/not-a-uuid', json({ status: 'idea' }, 'PATCH'))).status, 404)
  assert.equal((await routes.request('/not-a-uuid', { method: 'DELETE' })).status, 404)
})

test('maps duplicate renames to 409 and propagates other store failures', async () => {
  const id = randomUUID()
  const conflict = createTopicRoutes(memoryStore({ updateTopic: async () => { throw new Error('已存在同名选题') } }))
  assert.equal((await conflict.request(`/${id}`, json({ title: '重名' }, 'PATCH'))).status, 409)
  const broken = createTopicRoutes(memoryStore({ updateTopic: async () => { throw new Error('db down') } }))
  assert.equal((await broken.request(`/${id}`, json({ title: 'x' }, 'PATCH'))).status, 500)
})
