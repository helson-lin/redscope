import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StudioDraft, TrackedDraft } from '@redscope/contracts'
import { fetchTrackedDrafts, linkTrackedDraft, matchTrackedDrafts, recordStudioDraft, rejectTrackedDraft, unlinkTrackedDraft } from './import-api.ts'
import { formatPercentile, groupTrackedDrafts, studioDraftRecordInput } from './published.ts'

const id = '00000000-0000-4000-8000-000000000001'
const topicId = '00000000-0000-4000-8000-000000000002'
const draft: StudioDraft = {
  source: { kind: 'github', title: 'a/b', ownWork: true, id: 'a-b', url: 'https://github.com/a/b', author: 'a', text: '原文', images: [], cardImages: [], references: [], mode: 'api', warnings: [] },
  copy: { summary: 's', imageAnalysis: [], title: ' 我的标题 ', body: '正文', tags: ['开发'], factChecks: [] },
  imageMode: 'text-only', generatedAt: '2026-10-13T00:00:00.000Z', cards: null, cardTheme: 'paper', id, topicId: null,
}
const record = {
  id, title: '我的标题', sourceKind: 'github', sourceTitle: 'a/b', sourceUrl: 'https://github.com/a/b', ownWork: true, hasCards: false, topicId: null,
  status: 'pending', linkMethod: null, linkScore: null, sourceItemId: null, rejectedItemIds: [],
  exportedAt: '2026-10-13T00:00:00.000Z', linkedAt: null, createdAt: '2026-10-13T00:00:00.000Z', updatedAt: '2026-10-13T00:00:00.000Z',
}

async function withFetch(fetcher: typeof fetch, run: () => Promise<void>) {
  const original = globalThis.fetch
  globalThis.fetch = fetcher
  try { await run() } finally { globalThis.fetch = original }
}

test('studioDraftRecordInput uses the edited title, draft traits and the current topic', () => {
  assert.deepEqual(studioDraftRecordInput(draft, topicId), {
    id, title: '我的标题', sourceKind: 'github', sourceTitle: 'a/b', sourceUrl: 'https://github.com/a/b', ownWork: true, hasCards: false, topicId,
  })
  assert.equal(studioDraftRecordInput({ ...draft, topicId }).topicId, topicId)
  assert.equal(studioDraftRecordInput({ ...draft, cards: { cover: { title: 't', subtitle: '', image: null }, cards: [] } }).hasCards, true)
  assert.equal(studioDraftRecordInput({ ...draft, copy: { ...draft.copy, title: ' ' } }).title, 'a/b')
  assert.throws(() => studioDraftRecordInput({ ...draft, id: undefined }), /缺少 id/)
})

test('groupTrackedDrafts splits by status and keeps order; formatPercentile handles missing peers', () => {
  const drafts = [{ ...record, id: '1', status: 'linked' }, { ...record, id: '2', status: 'suggested' }, { ...record, id: '3' }, { ...record, id: '4', status: 'linked' }] as unknown as TrackedDraft[]
  const groups = groupTrackedDrafts(drafts)
  assert.deepEqual([groups.suggested, groups.linked, groups.pending].map((list) => list.map((item) => item.id)), [['2'], ['1', '4'], ['3']])
  assert.equal(formatPercentile(80), '同类 P80')
  assert.equal(formatPercentile(null), '同类不足')
})

test('tracking API client records, lists, matches and acts on drafts', async () => {
  const calls: Array<[string, string, unknown]> = []
  await withFetch(async (input, init) => {
    calls.push([String(input), init?.method ?? 'GET', init?.body ? JSON.parse(String(init.body)) : undefined])
    if (String(input).endsWith('/match')) return Response.json({ data: { linked: 1, suggested: 0 } })
    if (input === '/api/published' && !init?.method) return Response.json({ data: [{ ...record, note: null }] })
    return Response.json({ data: record })
  }, async () => {
    assert.equal((await recordStudioDraft(studioDraftRecordInput(draft))).id, id)
    assert.equal((await fetchTrackedDrafts())[0].note, null)
    assert.deepEqual(await matchTrackedDrafts(), { linked: 1, suggested: 0 })
    await linkTrackedDraft(id, 'n1')
    await rejectTrackedDraft(id)
    await unlinkTrackedDraft(id)
  })
  assert.deepEqual(calls.map(([url, method]) => `${method} ${url}`), [
    'POST /api/published', 'GET /api/published', 'POST /api/published/match',
    `POST /api/published/${id}/link`, `POST /api/published/${id}/reject`, `POST /api/published/${id}/unlink`,
  ])
  assert.deepEqual(calls[3][2], { sourceItemId: 'n1' })
  assert.equal(calls[4][2], undefined)
})

test('tracking API client surfaces server errors and rejects malformed payloads', async () => {
  await withFetch(async () => Response.json({ error: '这篇笔记已关联到其他草稿' }, { status: 409 }), async () => {
    await assert.rejects(linkTrackedDraft(id, 'n1'), /已关联到其他草稿/)
  })
  await withFetch(async () => Response.json({ data: [{ id: 'bad' }] }), async () => {
    await assert.rejects(fetchTrackedDrafts())
  })
})
