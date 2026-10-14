import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FeedItem, FeedRun, FeedSource, FeedStatus } from '@redscope/contracts'
import { collectFeedSource, createFeedSource, deleteFeedSource, fetchFeedItems, fetchFeedSources, fetchFeedStatus, promoteFeedItem, startFeedJob, updateFeedItem, updateFeedSource } from './import-api.ts'
import { countFeedItems, defaultFeedSourceName, describeFeedSources, feedRelevanceTier, feedTagColorIndex, feedTagHues, feedTagStyle, describeFeedRun, feedSourceGuides, filterFeedItems } from './feeds.ts'

const sourceId = '00000000-0000-4000-8000-0000000000a1'
const itemId = '00000000-0000-4000-8000-0000000000b1'
const source: FeedSource = { id: sourceId, kind: 'hackernews', target: '100', name: 'HN', weight: 3, enabled: true, lastFetchedAt: null, lastError: null, lastNewCount: 0, createdAt: '2026-10-14T00:00:00.000Z' }
function item(overrides: Partial<FeedItem> = {}): FeedItem {
  return { id: itemId, sourceId, sourceName: 'HN', sourceKind: 'hackernews', title: 'Post', url: 'https://a.example.com/1', author: '', excerpt: '', summary: null, tags: [], relevance: null, relevanceReason: null, status: 'new', topicId: null, publishedAt: null, fetchedAt: '2026-10-14T00:00:00.000Z', ...overrides }
}
function run(overrides: Partial<FeedRun> = {}): FeedRun {
  return { id: '00000000-0000-4000-8000-0000000000c1', kind: 'collect', trigger: 'manual', status: 'succeeded', stats: {}, error: null, startedAt: '2026-10-14T00:00:00.000Z', finishedAt: '2026-10-14T00:01:00.000Z', ...overrides }
}
const status: FeedStatus = { running: 'collect', runningSourceId: null, lastCollect: null, lastPick: null, nextCollectAt: null, autoPickHour: 8, modelConfigured: true }

async function withFetch(fetcher: (url: string, init?: RequestInit) => Promise<Response>, run: () => Promise<void>) {
  const original = globalThis.fetch
  globalThis.fetch = fetcher as typeof fetch
  try { await run() } finally { globalThis.fetch = original }
}

test('feedSourceGuides covers every source kind', () => {
  assert.deepEqual(Object.keys(feedSourceGuides).sort(), ['github', 'github_trending', 'hackernews', 'reddit', 'rss', 'youtube'])
  assert.equal(feedSourceGuides.github_trending.optional, true)
  assert.equal(feedSourceGuides.github.optional, true)
  assert.equal(feedSourceGuides.rss.optional, false)
})

test('defaultFeedSourceName derives readable names per kind', () => {
  assert.equal(defaultFeedSourceName('rss', 'https://www.example.com/feed.xml'), 'example.com')
  assert.equal(defaultFeedSourceName('rss', 'not a url'), 'RSS')
  assert.equal(defaultFeedSourceName('reddit', 'https://www.reddit.com/r/LocalLLaMA/'), 'r/LocalLLaMA')
  assert.equal(defaultFeedSourceName('reddit', 'LocalLLaMA'), 'r/LocalLLaMA')
  assert.equal(defaultFeedSourceName('hackernews', ''), 'Hacker News 100+')
  assert.equal(defaultFeedSourceName('github', 'topic:llm'), 'GitHub 新项目 · topic:llm')
  assert.equal(defaultFeedSourceName('github', ''), 'GitHub 新项目')
  assert.equal(defaultFeedSourceName('github_trending', ' typescript weekly '), 'GitHub Trending · typescript weekly')
  assert.equal(defaultFeedSourceName('github_trending', ''), 'GitHub Trending')
  assert.equal(defaultFeedSourceName('youtube', 'UCx'), 'YouTube 频道')
  assert.ok(defaultFeedSourceName('github', 'x'.repeat(100)).length <= 60)
})

test('describeFeedRun summarizes collect and pick results', () => {
  assert.equal(describeFeedRun(null), '还没有运行过')
  assert.equal(describeFeedRun(run({ status: 'running' })), '正在采集…')
  assert.equal(describeFeedRun(run({ kind: 'pick', status: 'running' })), '正在选题…')
  assert.equal(describeFeedRun(run({ status: 'failed', error: '模型服务限流' })), '失败：模型服务限流')
  assert.equal(describeFeedRun(run({ stats: { sources: 3, inserted: 12, summarized: 10, failedSources: 1 } })), '3 个信息源，新增 12 条，摘要 10 条，1 个源失败')
  assert.equal(describeFeedRun(run({ stats: { sources: 1, inserted: 5, summarized: 5, autoIgnored: 2 } })), '1 个信息源，新增 5 条，摘要 5 条，自动忽略 2 条无关内容')
  assert.equal(describeFeedRun(run({ kind: 'pick', stats: { candidates: 0, topics: 0 } })), '没有待选内容，先采集一次')
  assert.equal(describeFeedRun(run({ kind: 'pick', stats: { candidates: 40, topics: 3, duplicates: 1 } })), '从 40 条内容中选出 3 个选题（1 个与已有选题重名）')
})

test('filterFeedItems and countFeedItems work by status and source', () => {
  const items = [item(), item({ id: 'b', status: 'picked' }), item({ id: 'c', status: 'ignored', sourceId: null })]
  assert.deepEqual(filterFeedItems(items, { status: 'all', sourceId: null }).map((entry) => entry.id), [itemId, 'b', 'c'])
  assert.deepEqual(filterFeedItems(items, { status: 'new', sourceId: null }).map((entry) => entry.id), [itemId])
  assert.deepEqual(filterFeedItems(items, { status: 'all', sourceId }).map((entry) => entry.id), [itemId, 'b'])
  assert.deepEqual(countFeedItems(items), { new: 1, picked: 1, ignored: 1, all: 3 })
  assert.deepEqual(countFeedItems([]), { new: 0, picked: 0, ignored: 0, all: 0 })
})

test('feed API helpers call the expected endpoints and parse responses', async () => {
  const calls: Array<[string, string | undefined, unknown]> = []
  await withFetch(async (url, init) => {
    calls.push([url, init?.method, init?.body ? JSON.parse(String(init.body)) : undefined])
    if (url === '/api/feeds/status' || url.startsWith('/api/feeds/collect') || url.endsWith('/collect')) return Response.json({ data: status }, { status: url === '/api/feeds/status' ? 200 : 202 })
    if (url === '/api/feeds/sources' && init?.method === 'POST') return Response.json({ data: source, created: true }, { status: 201 })
    if (url === '/api/feeds/sources') return Response.json({ data: [source] })
    if (url.startsWith('/api/feeds/sources/') && init?.method === 'DELETE') return new Response(null, { status: 204 })
    if (url.startsWith('/api/feeds/sources/')) return Response.json({ data: { ...source, enabled: false } })
    if (url.endsWith('/topic')) return Response.json({ data: { topicId: 't1', created: true } }, { status: 201 })
    if (url.startsWith('/api/feeds/items/')) return Response.json({ data: item({ status: 'ignored' }) })
    return Response.json({ data: [item()] })
  }, async () => {
    assert.equal((await fetchFeedStatus()).running, 'collect')
    assert.equal((await fetchFeedSources())[0].name, 'HN')
    assert.equal((await createFeedSource({ kind: 'hackernews', target: '', name: 'HN' })).created, true)
    assert.equal((await updateFeedSource(sourceId, { enabled: false })).enabled, false)
    assert.equal((await collectFeedSource(sourceId)).running, 'collect')
    await deleteFeedSource(sourceId)
    assert.equal((await fetchFeedItems({ status: 'new', days: 3 })).length, 1)
    assert.equal((await fetchFeedItems()).length, 1)
    assert.equal((await updateFeedItem(itemId, 'ignored')).status, 'ignored')
    assert.deepEqual(await promoteFeedItem(itemId), { topicId: 't1', created: true })
    assert.equal((await startFeedJob('collect')).running, 'collect')
  })
  assert.deepEqual(calls.map(([url, method]) => `${method ?? 'GET'} ${url}`), [
    'GET /api/feeds/status',
    'GET /api/feeds/sources',
    'POST /api/feeds/sources',
    `PATCH /api/feeds/sources/${sourceId}`,
    `POST /api/feeds/sources/${sourceId}/collect`,
    `DELETE /api/feeds/sources/${sourceId}`,
    'GET /api/feeds/items?status=new&days=3',
    'GET /api/feeds/items',
    `PATCH /api/feeds/items/${itemId}`,
    `POST /api/feeds/items/${itemId}/topic`,
    'POST /api/feeds/collect',
  ])
  assert.deepEqual(calls[2][2], { kind: 'hackernews', target: '', name: 'HN' })
  assert.deepEqual(calls[8][2], { status: 'ignored' })
})

test('feed API helpers surface server errors', async () => {
  await withFetch(async () => Response.json({ error: '已有采集或选题任务在运行，请稍后再试' }, { status: 409 }), async () => {
    await assert.rejects(startFeedJob('pick'), /已有采集或选题任务/)
  })
  await withFetch(async () => Response.json({ data: [{ id: 'bad' }] }), async () => {
    await assert.rejects(fetchFeedSources())
  })
})


test('describeFeedSources summarizes counts, disabled sources and failures', () => {
  assert.equal(describeFeedSources([]), '还没有信息源，展开添加')
  assert.equal(describeFeedSources([source, source]), '2 个')
  assert.equal(describeFeedSources([source, { ...source, enabled: false, lastError: 'x' }, { ...source, lastError: '失败' }]), '3 个 · 2 个启用 · 1 个采集失败')
})

test('feedRelevanceTier splits relevance at 7 and 4', () => {
  assert.deepEqual([10, 7, 6, 4, 3, 0].map(feedRelevanceTier), ['high', 'high', 'medium', 'medium', 'low', 'low'])
})

test('feedTagColorIndex is stable, case-insensitive and spreads tags across the palette', () => {
  assert.equal(feedTagColorIndex('MCP'), feedTagColorIndex(' mcp '))
  const tags = ['AI编程', 'MCP', '开源模型', 'Python', '显卡', 'Agent', '效率工具', 'TypeScript', '开源字体', 'Rust', '语音', 'iOS开发']
  const indexes = tags.map(feedTagColorIndex)
  assert.ok(indexes.every((index) => Number.isInteger(index) && index >= 0 && index < feedTagHues.length))
  assert.ok(new Set(indexes).size >= 5)
})

test('feedTagStyle mixes the tag hue with the theme colors', () => {
  const style = feedTagStyle('MCP')
  const hue = feedTagHues[feedTagColorIndex('MCP')]
  assert.equal(style.backgroundColor, `color-mix(in oklab, ${hue} 14%, var(--card))`)
  assert.equal(style.color, `color-mix(in oklab, ${hue} 72%, var(--foreground))`)
})
