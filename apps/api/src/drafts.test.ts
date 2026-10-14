import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StudioDraftSummary, StudioStoredDraft } from '@redscope/contracts'
import { createDraftRoutes, type DraftStore } from './drafts.ts'

const id = '00000000-0000-4000-8000-0000000000a1'
const draft: StudioStoredDraft = {
  id, source: { kind: 'text', url: '', id: 'text-1', title: '', author: '手动提供', text: '原文', images: [], cardImages: [], references: [], mode: 'manual', warnings: [], ownWork: false },
  copy: { summary: 's', imageAnalysis: [], title: '标题', body: '正文', tags: ['a'], factChecks: [] }, imageMode: 'text-only', generatedAt: '2026-10-13T00:00:00.000Z',
  // 编辑中的卡片可以暂时超出导出限制
  cards: { cover: { title: '封面'.repeat(20), subtitle: '', image: null }, cards: [{ heading: '一张', points: [''], image: null }] }, cardTheme: 'ink', topicId: null,
}

function memoryStore(overrides: Partial<DraftStore> = {}) {
  const contents = new Map<string, unknown>()
  const summary = (value: StudioStoredDraft): StudioDraftSummary => ({
    id: value.id, title: value.copy.title, sourceKind: value.source.kind, sourceTitle: value.source.title, topicId: value.topicId,
    status: 'pending', exportedAt: null, linkedAt: null, updatedAt: '2026-10-13T00:00:00.000Z', hasContent: true,
  })
  const store: DraftStore & { contents: Map<string, unknown> } = {
    contents,
    saveContent: async (value) => { contents.set(value.id, value); return summary(value) },
    listSummaries: async () => [...contents.values()].map((value) => summary(value as StudioStoredDraft)),
    getContent: async (draftId) => contents.get(draftId) ?? null,
    deleteDraft: async (draftId) => contents.delete(draftId) ? 'deleted' : 'missing',
    ...overrides,
  }
  return store
}

const put = (path: string, body: unknown) => ({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) })

test('saves, lists and reads drafts, accepting cards that exceed export limits while editing', async () => {
  const routes = createDraftRoutes(memoryStore())
  const saved = await routes.request(`/${id}`, put(`/${id}`, { draft }))
  assert.equal(saved.status, 200)
  assert.equal(((await saved.json()) as { data: StudioDraftSummary }).data.title, '标题')
  const list = (await (await routes.request('/')).json()) as { data: StudioDraftSummary[] }
  assert.deepEqual(list.data.map((item) => item.id), [id])
  const read = (await (await routes.request(`/${id}`)).json()) as { data: StudioStoredDraft }
  assert.deepEqual([read.data.cardTheme, read.data.cards?.cards[0].points], ['ink', ['']])
})

test('rejects mismatched ids, invalid bodies, unknown ids and oversized drafts', async () => {
  const routes = createDraftRoutes(memoryStore())
  const other = '00000000-0000-4000-8000-0000000000a2'
  assert.equal((await routes.request(`/${other}`, put(`/${other}`, { draft }))).status, 400)
  assert.equal((await routes.request(`/${id}`, put(`/${id}`, { draft: { ...draft, id: 'bad' } }))).status, 400)
  assert.equal((await routes.request(`/${id}`, put(`/${id}`, { draft, extra: 1 }))).status, 400)
  assert.equal((await routes.request('/bad', put('/bad', { draft }))).status, 404)
  assert.equal((await routes.request('/bad')).status, 404)
  assert.equal((await routes.request(`/${id}`)).status, 404)
  const huge = { draft: { ...draft, copy: { ...draft.copy, body: '长'.repeat(200_000) } } }
  assert.equal((await routes.request(`/${id}`, put(`/${id}`, huge))).status, 413)
})

test('reports stored content that no longer matches the schema', async () => {
  const routes = createDraftRoutes(memoryStore({ getContent: async () => ({ id, legacy: true }) }))
  assert.equal((await routes.request(`/${id}`)).status, 422)
})

test('deletes drafts but refuses linked ones', async () => {
  const store = memoryStore()
  const routes = createDraftRoutes(store)
  await routes.request(`/${id}`, put(`/${id}`, { draft }))
  assert.equal((await routes.request(`/${id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await routes.request(`/${id}`, { method: 'DELETE' })).status, 404)
  assert.equal((await routes.request('/bad', { method: 'DELETE' })).status, 404)
  const linked = createDraftRoutes(memoryStore({ deleteDraft: async () => 'linked' }))
  const response = await linked.request(`/${id}`, { method: 'DELETE' })
  assert.equal(response.status, 409)
  assert.match(((await response.json()) as { error: string }).error, /取消关联/)
})
