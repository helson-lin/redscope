import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StudioDraftRecord } from '@redscope/contracts'
import type { BenchmarkItem } from './content-benchmark.ts'
import { createPublishedRoutes, runDraftMatching, trackDrafts, type PublishedStore } from './published.ts'

const now = new Date('2026-10-13T00:00:00Z')
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function note(noteId: string, title: string, views: number, publishedAt = '2026-10-11T00:00:00.000Z'): BenchmarkItem {
  return { id: noteId, title, publishedAt, contentType: '图文', impressions: views * 10, views, coverClickRate: 8, likes: views / 10, comments: 1, favorites: 2, shares: 0, followersGained: 1, averageWatchSeconds: 0, tags: [] }
}

function record(n: number, title: string, extra: Partial<StudioDraftRecord> = {}): StudioDraftRecord {
  return {
    id: id(n), title, sourceKind: 'github', sourceTitle: '', sourceUrl: '', ownWork: false, hasCards: false, topicId: null,
    status: 'pending', linkMethod: null, linkScore: null, sourceItemId: null, rejectedItemIds: [],
    exportedAt: '2026-10-10T00:00:00.000Z', linkedAt: null, createdAt: '2026-10-10T00:00:00.000Z', updatedAt: '2026-10-10T00:00:00.000Z', ...extra,
  }
}

function memoryStore(records: StudioDraftRecord[], notes: BenchmarkItem[], overrides: Partial<PublishedStore> = {}) {
  const topics: string[] = []
  const store: PublishedStore & { records: StudioDraftRecord[]; topics: string[] } = {
    records, topics,
    listRecords: async () => records,
    saveRecord: async (input) => { const saved = record(0, input.title, input); records.push(saved); return saved },
    linkRecord: async (draftId, link) => {
      const index = records.findIndex((item) => item.id === draftId)
      if (index < 0) return null
      if (records.some((item) => item.id !== draftId && item.sourceItemId === link.sourceItemId)) throw new Error('这篇笔记已关联到其他草稿')
      records[index] = { ...records[index], status: link.status, linkMethod: link.method, linkScore: link.score, sourceItemId: link.sourceItemId }
      return records[index]
    },
    rejectSuggestion: async (draftId) => {
      const index = records.findIndex((item) => item.id === draftId && item.status === 'suggested')
      if (index < 0) return null
      records[index] = { ...records[index], status: 'pending', rejectedItemIds: [...records[index].rejectedItemIds, records[index].sourceItemId!], sourceItemId: null }
      return records[index]
    },
    unlinkRecord: async (draftId) => {
      const index = records.findIndex((item) => item.id === draftId)
      if (index < 0) return null
      records[index] = { ...records[index], status: 'pending', sourceItemId: null, linkMethod: null }
      return records[index]
    },
    latestNotes: async () => notes,
    markTopicPublished: async (topicId) => { topics.push(topicId) },
    ...overrides,
  }
  return store
}

const json = (body: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const peers = [note('p1', '其他一', 100), note('p2', '其他二', 200), note('p3', '其他三', 300)]

test('trackDrafts attaches performance and percentiles for linked notes only', () => {
  const tracked = trackDrafts([record(1, 'A', { status: 'linked', sourceItemId: 'n1' }), record(2, 'B'), record(3, 'C', { status: 'linked', sourceItemId: 'gone' })], [note('n1', 'A', 400), ...peers], now)
  assert.deepEqual([tracked[0].note?.views, tracked[0].note?.viewsPercentile, tracked[0].note?.ageDays], [400, 100, 2])
  assert.equal(tracked[1].note, null)
  assert.equal(tracked[2].note, null)
})

test('runDraftMatching links exact titles, suggests similar ones and marks source topics published', async () => {
  const store = memoryStore([record(1, 'FanBar 风扇控制', { topicId: id(9) }), record(2, '菜单栏管 Mac 风扇'), record(3, '已关联', { status: 'linked', sourceItemId: 'n3' })], [])
  const result = await runDraftMatching(store, [note('n1', 'FanBar风扇控制', 10), note('n2', '用菜单栏管 Mac 风扇', 10), note('n3', '已关联', 10)])
  assert.deepEqual(result, { linked: 1, suggested: 1 })
  assert.deepEqual(store.records.map((item) => [item.status, item.sourceItemId]), [['linked', 'n1'], ['suggested', 'n2'], ['linked', 'n3']])
  assert.deepEqual(store.topics, [id(9)])
})

test('runDraftMatching reads the latest notes by default and survives single write failures', async () => {
  const errors: unknown[] = []
  const originalError = console.error
  console.error = (...args: unknown[]) => { errors.push(args) }
  try {
    const store = memoryStore([record(1, '标题一'), record(2, '标题二')], [note('n1', '标题一', 1), note('n2', '标题二', 1)], {
      linkRecord: async (draftId) => { if (draftId === id(1)) throw new Error('boom'); return record(2, '标题二', { status: 'linked', sourceItemId: 'n2' }) },
    })
    assert.deepEqual(await runDraftMatching(store), { linked: 1, suggested: 0 })
    assert.equal(errors.length, 1)
  } finally { console.error = originalError }
})

test('routes record drafts, list tracked drafts and run matching', async () => {
  const store = memoryStore([], [note('n1', '新草稿', 50), ...peers])
  const routes = createPublishedRoutes(store, () => now)
  assert.equal((await routes.request('/', json({ id: id(5), title: '新草稿', sourceKind: 'web' }))).status, 200)
  assert.equal((await routes.request('/', json({ id: 'bad', title: 'x', sourceKind: 'web' }))).status, 400)
  const matched = await (await routes.request('/match', { method: 'POST' })).json() as { data: { linked: number } }
  assert.equal(matched.data.linked, 1)
  const list = await (await routes.request('/')).json() as { data: Array<{ status: string; note: { views: number } | null }> }
  assert.deepEqual([list.data[0].status, list.data[0].note?.views], ['linked', 50])
})

test('link confirms suggestions, links manually, rejects unknown notes and maps conflicts', async () => {
  const store = memoryStore([
    record(1, 'A', { status: 'suggested', sourceItemId: 'n1', linkMethod: 'similar', linkScore: 0.7, topicId: id(8) }),
    record(2, 'B'),
    record(3, 'C', { status: 'linked', sourceItemId: 'n3' }),
  ], [note('n1', 'A', 1), note('n2', 'B', 1), note('n3', 'C', 1)])
  const routes = createPublishedRoutes(store, () => now)
  const confirmed = await (await routes.request(`/${id(1)}/link`, json({ sourceItemId: 'n1' }))).json() as { data: StudioDraftRecord }
  assert.deepEqual([confirmed.data.status, confirmed.data.linkMethod, confirmed.data.linkScore], ['linked', 'similar', 0.7])
  assert.deepEqual(store.topics, [id(8)])
  const manual = await (await routes.request(`/${id(2)}/link`, json({ sourceItemId: 'n2' }))).json() as { data: StudioDraftRecord }
  assert.deepEqual([manual.data.linkMethod, manual.data.linkScore], ['manual', null])
  assert.equal((await routes.request(`/${id(2)}/link`, json({ sourceItemId: 'missing' }))).status, 400)
  assert.equal((await routes.request(`/${id(2)}/link`, json({ sourceItemId: 'n3' }))).status, 409)
  assert.equal((await routes.request(`/${id(7)}/link`, json({ sourceItemId: 'n2' }))).status, 404)
  assert.equal((await routes.request('/bad/link', json({ sourceItemId: 'n2' }))).status, 404)
  assert.equal((await routes.request(`/${id(2)}/link`, json({}))).status, 400)
})

test('reject only applies to suggestions and unlink resets a link', async () => {
  const store = memoryStore([record(1, 'A', { status: 'suggested', sourceItemId: 'n1' }), record(2, 'B', { status: 'linked', sourceItemId: 'n2' })], [])
  const routes = createPublishedRoutes(store, () => now)
  const rejected = await (await routes.request(`/${id(1)}/reject`, { method: 'POST' })).json() as { data: StudioDraftRecord }
  assert.deepEqual([rejected.data.status, rejected.data.rejectedItemIds], ['pending', ['n1']])
  assert.equal((await routes.request(`/${id(2)}/reject`, { method: 'POST' })).status, 404)
  assert.equal(((await (await routes.request(`/${id(2)}/unlink`, { method: 'POST' })).json()) as { data: StudioDraftRecord }).data.status, 'pending')
  assert.equal((await routes.request(`/${id(9)}/unlink`, { method: 'POST' })).status, 404)
  assert.equal((await routes.request('/bad/reject', { method: 'POST' })).status, 404)
})

test('drafts that were never exported are not matched or listed by the tracker', async () => {
  const store = memoryStore([record(1, '还在编辑', { exportedAt: null }), record(2, '已导出')], [note('n1', '还在编辑', 1), note('n2', '已导出', 1)])
  assert.deepEqual(await runDraftMatching(store), { linked: 1, suggested: 0 })
  assert.deepEqual(store.records.map((item) => [item.title, item.status]), [['还在编辑', 'pending'], ['已导出', 'linked']])
  const list = await (await createPublishedRoutes(store, () => now).request('/')).json() as { data: StudioDraftRecord[] }
  assert.deepEqual(list.data.map((item) => item.title), ['已导出'])
})
