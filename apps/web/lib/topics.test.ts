import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Topic } from '@redscope/contracts'
import { createTopic, deleteTopic, fetchTopics, updateTopic } from './import-api.ts'
import { filterTopics, topicScoreTier, studioDirectionMaxLength, studioTextMaxLength, topicStudioBrief, topicStudioDirection } from './topics.ts'

const id = '00000000-0000-4000-8000-000000000001'
function topic(overrides: Partial<Topic> = {}): Topic {
  return {
    id, title: '选题', angle: '', rationale: '', pillar: null, note: '', status: 'idea', source: 'manual', sourceItemId: null, sourceItemTitle: null, score: null, sourceLinks: [],
    createdAt: '2026-10-13T00:00:00.000Z', updatedAt: '2026-10-13T00:00:00.000Z', ...overrides,
  }
}

async function withFetch(fetcher: typeof fetch, run: () => Promise<void>) {
  const original = globalThis.fetch
  globalThis.fetch = fetcher
  try { await run() } finally { globalThis.fetch = original }
}

test('filterTopics handles active/all/specific statuses and pillar filters', () => {
  const topics = [topic({ status: 'idea', pillar: '教程' }), topic({ status: 'drafting' }), topic({ status: 'published', pillar: '教程' }), topic({ status: 'dropped' })]
  assert.equal(filterTopics(topics, { status: 'active', pillar: null }).length, 2)
  assert.equal(filterTopics(topics, { status: 'all', pillar: null }).length, 4)
  assert.equal(filterTopics(topics, { status: 'published', pillar: null }).length, 1)
  assert.equal(filterTopics(topics, { status: 'all', pillar: '教程' }).length, 2)
  assert.equal(filterTopics(topics, { status: 'active', pillar: '' }).length, 1)
})

test('topicStudioDirection includes filled fields and respects the studio length limit', () => {
  assert.equal(topicStudioDirection({ title: 'A', angle: '', pillar: null }), '选题：A')
  assert.equal(topicStudioDirection({ title: 'A', angle: '对比', pillar: '测评' }), '选题：A\n内容支柱：测评\n切入角度：对比')
  assert.equal(topicStudioDirection({ title: 'A', angle: '长'.repeat(1000), pillar: null }).length, studioDirectionMaxLength)
})

test('topic API client lists, creates, updates and deletes', async () => {
  const calls: Array<[string, RequestInit | undefined]> = []
  await withFetch(async (input, init) => {
    calls.push([String(input), init])
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    if (init?.method === 'POST') return Response.json({ data: topic(), created: false })
    if (String(input).startsWith('/api/topics?') || input === '/api/topics') return Response.json({ data: [topic()] })
    return Response.json({ data: topic({ status: 'planned' }) })
  }, async () => {
    assert.equal((await fetchTopics()).length, 1)
    await fetchTopics('drafting')
    assert.deepEqual((await createTopic({ title: '选题' })).created, false)
    assert.equal((await updateTopic(id, { status: 'planned' })).status, 'planned')
    await deleteTopic(id)
  })
  assert.deepEqual(calls.map(([url, init]) => [url, init?.method ?? 'GET']), [
    ['/api/topics', 'GET'], ['/api/topics?status=drafting', 'GET'], ['/api/topics', 'POST'], [`/api/topics/${id}`, 'PATCH'], [`/api/topics/${id}`, 'DELETE'],
  ])
})

test('topic API client surfaces server errors and rejects malformed payloads', async () => {
  await withFetch(async () => Response.json({ error: '内容支柱不存在，请先在账号画像中添加' }, { status: 400 }), async () => {
    await assert.rejects(createTopic({ title: 'x', pillar: '杂谈' }), /内容支柱不存在/)
  })
  await withFetch(async () => Response.json({ error: '未找到对应选题' }, { status: 404 }), async () => {
    await assert.rejects(deleteTopic(id), /未找到对应选题/)
  })
  await withFetch(async () => Response.json({ data: [{ id: 'bad' }] }), async () => {
    await assert.rejects(fetchTopics())
  })
})

test('topicStudioBrief lists the filled topic fields with the title first and respects the length limit', () => {
  assert.equal(topicStudioBrief({ title: 'A', angle: '', pillar: null, rationale: '', note: '' }), '选题：A')
  assert.equal(topicStudioBrief({ title: 'A', angle: '对比', pillar: '测评', rationale: '收藏高', note: '用自己的项目' }), '选题：A\n内容支柱：测评\n切入角度：对比\n为什么值得做：收藏高\n备注：用自己的项目')
  assert.equal(topicStudioBrief({ title: 'A', angle: '', pillar: null, rationale: '长'.repeat(20000), note: '' }).length, studioTextMaxLength)
  assert.equal(topicStudioBrief({ title: 'A', angle: '', pillar: null, rationale: '', note: '', sourceLinks: [{ title: 'MCP spec', url: 'https://a.example.com/1' }] }), '选题：A\n参考来源：\n- MCP spec https://a.example.com/1')
})

test('topicScoreTier splits scores at 75 and 60', () => {
  assert.deepEqual([100, 75, 74, 60, 59, 0].map(topicScoreTier), ['high', 'high', 'medium', 'medium', 'low', 'low'])
})
