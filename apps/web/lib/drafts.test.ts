import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StudioDraftSummary, StudioStoredDraft } from '@redscope/contracts'
import { deleteStoredDraft, fetchDraftSummaries, fetchStoredDraft, saveStoredDraft } from './import-api.ts'
import { draftStatusLabel, latestDraftForTopic, parseStoredDraft } from './drafts.ts'

const id = '00000000-0000-4000-8000-0000000000b1'
const topicId = '00000000-0000-4000-8000-0000000000b2'
const draft: StudioStoredDraft = {
  id, source: { kind: 'topic', url: '', id: 'topic-1', title: '选题', author: '选题库', text: '选题：A', images: [], cardImages: [], references: [], mode: 'manual', warnings: [], ownWork: false },
  copy: { summary: 's', imageAnalysis: [], title: '标题', body: '正文', tags: ['a'], factChecks: [] }, imageMode: 'text-only', generatedAt: '2026-10-13T00:00:00.000Z', cards: null, cardTheme: 'paper', topicId,
}
const summary = (extra: Partial<StudioDraftSummary>): StudioDraftSummary => ({
  id, title: '标题', sourceKind: 'topic', sourceTitle: '选题', topicId, status: 'pending', exportedAt: null, linkedAt: null, updatedAt: '2026-10-13T00:00:00.000Z', hasContent: true, ...extra,
})

async function withFetch(fetcher: typeof fetch, run: () => Promise<void>) {
  const original = globalThis.fetch
  globalThis.fetch = fetcher
  try { await run() } finally { globalThis.fetch = original }
}

test('draftStatusLabel distinguishes drafts, exported, suggested and published', () => {
  assert.equal(draftStatusLabel({ status: 'pending', exportedAt: null }), '草稿')
  assert.equal(draftStatusLabel({ status: 'pending', exportedAt: '2026-10-13T00:00:00.000Z' }), '待发布')
  assert.equal(draftStatusLabel({ status: 'suggested', exportedAt: '2026-10-13T00:00:00.000Z' }), '待确认')
  assert.equal(draftStatusLabel({ status: 'linked', exportedAt: '2026-10-13T00:00:00.000Z' }), '已发布')
})

test('latestDraftForTopic returns the newest editable draft of that topic', () => {
  const other = '00000000-0000-4000-8000-0000000000b3'
  const list = [summary({ id: 'a', topicId: other }), summary({ id: 'b', status: 'linked' }), summary({ id: 'c', hasContent: false }), summary({ id: 'd' }), summary({ id: 'e' })]
  assert.equal(latestDraftForTopic(list, topicId)?.id, 'd')
  assert.equal(latestDraftForTopic(list.slice(0, 3), topicId), null)
})

test('parseStoredDraft validates drafts and gives legacy drafts without an id a new one', () => {
  assert.equal(parseStoredDraft(draft)?.id, id)
  const { id: _id, ...legacy } = draft
  assert.equal(parseStoredDraft(legacy, () => id)?.id, id)
  assert.equal(parseStoredDraft({ ...draft, copy: null }), null)
  assert.equal(parseStoredDraft(null), null)
  assert.equal(parseStoredDraft([draft]), null)
})

test('draft box API client lists, reads, saves and deletes drafts', async () => {
  const calls: Array<[string, string, unknown]> = []
  await withFetch(async (input, init) => {
    calls.push([String(input), init?.method ?? 'GET', init?.body ? JSON.parse(String(init.body)) : undefined])
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    if (init?.method === 'PUT') return Response.json({ data: summary({}) })
    if (input === '/api/drafts') return Response.json({ data: [summary({})] })
    return Response.json({ data: draft })
  }, async () => {
    assert.equal((await fetchDraftSummaries())[0].id, id)
    assert.equal((await fetchStoredDraft(id)).copy.body, '正文')
    assert.equal((await saveStoredDraft(draft)).hasContent, true)
    await deleteStoredDraft(id)
  })
  assert.deepEqual(calls.map(([url, method]) => `${method} ${url}`), ['GET /api/drafts', `GET /api/drafts/${id}`, `PUT /api/drafts/${id}`, `DELETE /api/drafts/${id}`])
  assert.deepEqual(calls[2][2], { draft })
})

test('draft box API client surfaces server errors', async () => {
  await withFetch(async () => Response.json({ error: '这篇草稿已关联发布的笔记，请先在发布追踪里取消关联再删除' }, { status: 409 }), async () => {
    await assert.rejects(deleteStoredDraft(id), /取消关联/)
  })
  await withFetch(async () => Response.json({ error: '草稿内容格式已不兼容，无法打开' }, { status: 422 }), async () => {
    await assert.rejects(fetchStoredDraft(id), /不兼容/)
  })
})

test('uploadStudioAsset posts the file as multipart and returns the id', async () => {
  const { uploadStudioAsset } = await import('./import-api.ts')
  let sent: FormData | null = null
  await withFetch(async (input, init) => {
    assert.equal(input, '/api/studio/assets')
    sent = init?.body as FormData
    return Response.json({ data: { id } }, { status: 201 })
  }, async () => {
    assert.equal(await uploadStudioAsset(new File([new Uint8Array([1])], 'shot.png', { type: 'image/png' })), id)
  })
  assert.equal((sent!.get('file') as File).name, 'shot.png')
  await withFetch(async () => Response.json({ error: '截图超过 5 MB' }, { status: 413 }), async () => {
    await assert.rejects(uploadStudioAsset(new File([new Uint8Array([1])], 'x.png')), /5 MB/)
  })
})
