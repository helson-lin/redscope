import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import type { FeedItem, FeedRun, FeedSource, Topic } from '@redscope/contracts'
import { autoPickHour, minRelevance, createFeedRoutes, createFeedRunner, entriesToItems, itemToTopicCreate, readFeedStatus, runCollect, runPick, shouldAutoPick, type FeedDeps, type FeedStore } from './feeds.ts'
import type { FeedEntry } from './feed-parse.ts'

const now = new Date('2026-10-14T02:00:00Z') // 北京时间 10:00

let profileText = ''

function memoryStore() {
  const sources: FeedSource[] = []
  const items: Array<FeedItem & { hash: string }> = []
  const runs: FeedRun[] = []
  const topics: Topic[] = []
  const store: FeedStore = {
    listSources: async () => sources,
    createSource: async (input) => {
      const existing = sources.find((source) => source.kind === input.kind && source.target === input.target)
      if (existing) return { source: existing, created: false }
      const source: FeedSource = { id: randomUUID(), ...input, enabled: true, lastFetchedAt: null, lastError: null, lastNewCount: 0, createdAt: now.toISOString() }
      sources.push(source)
      return { source, created: true }
    },
    updateSource: async (id, update) => { const source = sources.find((item) => item.id === id); return source ? Object.assign(source, update) : null },
    deleteSource: async (id) => { const index = sources.findIndex((item) => item.id === id); if (index >= 0) sources.splice(index, 1); return index >= 0 },
    recordSourceFetch: async (id, { error, newCount }) => { Object.assign(sources.find((item) => item.id === id)!, { lastError: error, lastNewCount: newCount, lastFetchedAt: now.toISOString() }) },
    insertItems: async (rows) => {
      let inserted = 0
      for (const row of rows) {
        if (items.some((item) => item.hash === row.contentHash)) continue
        items.push({ id: randomUUID(), hash: row.contentHash, sourceId: row.sourceId, sourceName: row.sourceName, sourceKind: row.sourceKind, title: row.title, url: row.url, author: row.author, excerpt: row.excerpt, summary: null, tags: [], relevance: null, relevanceReason: null, status: 'new', topicId: null, publishedAt: row.publishedAt, fetchedAt: now.toISOString() })
        inserted += 1
      }
      return inserted
    },
    listItems: async ({ status }) => items.filter((item) => !status || item.status === status),
    getItem: async (id) => items.find((item) => item.id === id) ?? null,
    updateItemStatus: async (id, status) => { const item = items.find((row) => row.id === id); if (item && item.status !== 'picked') item.status = status; return item ?? null },
    listUnsummarized: async (limit, needRelevance) => items.filter((item) => item.status === 'new' && (!item.summary || (needRelevance && item.relevance === null))).slice(0, limit),
    saveSummaries: async (summaries) => {
      for (const summary of summaries) {
        const item = items.find((row) => row.id === summary.id)!
        Object.assign(item, { summary: summary.summary, tags: summary.tags, relevance: summary.relevance, relevanceReason: summary.relevanceReason || null })
        if (summary.ignore && item.status === 'new') item.status = 'ignored'
      }
    },
    loadAccountProfile: async () => profileText,
    listCandidates: async () => items.filter((item) => item.status === 'new').map((item) => ({ ...item, weight: 3 })),
    markPicked: async (ids, topicId) => { for (const item of items) if (ids.includes(item.id)) Object.assign(item, { status: 'picked', topicId }) },
    startRun: async (kind, trigger) => { const run: FeedRun = { id: randomUUID(), kind, trigger, status: 'running', stats: {}, error: null, startedAt: now.toISOString(), finishedAt: null }; runs.push(run); return run },
    finishRun: async (id, result) => { Object.assign(runs.find((run) => run.id === id)!, result, { finishedAt: now.toISOString() }) },
    lastRun: async (kind) => runs.filter((run) => run.kind === kind).at(-1) ?? null,
    failInterruptedRuns: async () => {},
    loadPickContext: async () => ({ accountContext: '', recentTopics: [], pillars: [] }),
    createTopic: async (input) => {
      const existing = topics.find((topic) => topic.title === input.title)
      if (existing) return { topic: existing, created: false }
      const topic: Topic = { id: randomUUID(), ...input, status: 'idea', createdAt: now.toISOString(), updatedAt: now.toISOString() }
      topics.push(topic)
      return { topic, created: true }
    },
  }
  return { store, sources, items, runs, topics }
}

const entry = (url: string, title = 'Post'): FeedEntry => ({ title, url, author: '', publishedAt: null, text: 'body' })

function deps(overrides: Partial<FeedDeps> = {}): FeedDeps {
  return {
    collectSource: async () => [entry('https://a.example.com/1'), entry('https://a.example.com/1?utm_source=x'), entry('https://a.example.com/2')],
    summarize: async (items) => items.map((item) => ({ id: item.id, summary: `摘要 ${item.title}`, tags: ['AI'], relevance: null, relevanceReason: '' })),
    pick: async (candidates) => [{ title: '选题 A', whyNow: '', targetReader: '', userValue: '', angle: '', pillar: null, risk: '', scores: { novelty: 8, relevance: 8, actionability: 8, differentiation: 8, history: 8 }, score: 80, itemIds: [candidates[0].id] }],
    modelConfigured: () => true,
    now: () => now,
    ...overrides,
  }
}

test('entriesToItems hashes links and removes duplicates within a batch', () => {
  const items = entriesToItems({ id: 's', name: 'Blog', kind: 'rss' }, [entry('https://x.example.com/a'), entry('http://www.x.example.com/a/'), entry('https://x.example.com/b')])
  assert.equal(items.length, 2)
  assert.equal(items[0].sourceName, 'Blog')
  assert.match(items[0].contentHash, /^[0-9a-f]{64}$/)
})

test('runCollect dedupes across sources, records per-source results and summarizes new items', async () => {
  const { store, sources, items } = memoryStore()
  await store.createSource({ kind: 'rss', target: 'https://a.example.com/rss', name: 'A', weight: 3 })
  await store.createSource({ kind: 'hackernews', target: '100', name: 'HN', weight: 3 })
  await store.createSource({ kind: 'reddit', target: 'off', name: 'Off', weight: 3 })
  sources[2].enabled = false
  const result = await runCollect(store, deps())
  assert.equal(result.status, 'succeeded')
  assert.deepEqual(result.stats, { sources: 2, fetched: 4, inserted: 2, summarized: 2, autoIgnored: 0, failedSources: 0 })
  assert.deepEqual(sources.map((source) => source.lastNewCount), [2, 0, 0])
  assert.equal(sources[2].lastFetchedAt, null)
  assert.ok(items.every((item) => item.summary?.startsWith('摘要')))
})

test('runCollect isolates failing sources, fails only when every source fails, and tolerates summary errors', async () => {
  const { store, sources } = memoryStore()
  await store.createSource({ kind: 'rss', target: 'https://bad.example.com', name: 'Bad', weight: 3 })
  const failing = deps({ collectSource: async () => { throw new Error('订阅读取失败') } })
  const failed = await runCollect(store, failing)
  assert.equal(failed.status, 'failed')
  assert.match(failed.error!, /Bad：订阅读取失败/)
  assert.equal(sources[0].lastError, '订阅读取失败')

  await store.createSource({ kind: 'rss', target: 'https://ok.example.com', name: 'OK', weight: 3 })
  const partial = await runCollect(store, deps({
    collectSource: async (source) => { if (source.name === 'Bad') throw new Error('x'); return [entry('https://ok.example.com/1')] },
    summarize: async () => { throw new Error('模型服务限流') },
  }))
  assert.equal(partial.status, 'succeeded')
  assert.match(partial.error!, /摘要：模型服务限流/)
  assert.equal(partial.stats.summarized, 0)
})

test('runCollect skips summaries when no model is configured', async () => {
  const { store, items } = memoryStore()
  await store.createSource({ kind: 'rss', target: 'https://a.example.com', name: 'A', weight: 3 })
  let called = false
  await runCollect(store, deps({ modelConfigured: () => false, summarize: async () => { called = true; return [] } }))
  assert.equal(called, false)
  assert.ok(items.every((item) => item.summary === null))
})

test('runPick creates feed topics, marks their items picked and counts duplicates', async () => {
  const { store, items, topics } = memoryStore()
  await store.insertItems(entriesToItems({ id: randomUUID(), name: 'A', kind: 'rss' }, [entry('https://a.example.com/1'), entry('https://a.example.com/2')]))
  const result = await runPick(store, deps())
  assert.deepEqual(result.stats, { candidates: 2, topics: 1, duplicates: 0 })
  assert.equal(topics[0].source, 'feed')
  assert.equal(topics[0].score, 80)
  assert.deepEqual([items[0].status, items[0].topicId, items[1].status], ['picked', topics[0].id, 'new'])
  const again = await runPick(store, deps())
  assert.deepEqual(again.stats, { candidates: 1, topics: 0, duplicates: 1 })
})

test('runPick returns early without candidates and requires a model', async () => {
  const { store } = memoryStore()
  let called = false
  assert.deepEqual((await runPick(store, deps({ pick: async () => { called = true; return [] } }))).stats, { candidates: 0, topics: 0, duplicates: 0 })
  assert.equal(called, false)
  await assert.rejects(runPick(store, deps({ modelConfigured: () => false })), /DEEPSEEK_API_KEY/)
})

test('shouldAutoPick runs once per Shanghai day after the configured hour', () => {
  assert.equal(shouldAutoPick(null, now, 8), true)
  assert.equal(shouldAutoPick(null, now, 11), false)
  assert.equal(shouldAutoPick({ status: 'succeeded', startedAt: '2026-10-14T00:30:00Z' }, now, 8), false)
  assert.equal(shouldAutoPick({ status: 'failed', startedAt: '2026-10-14T00:30:00Z' }, now, 8), true)
  // 北京时间 10-13 23:30，属于前一天
  assert.equal(shouldAutoPick({ status: 'succeeded', startedAt: '2026-10-13T15:30:00Z' }, now, 8), true)
})

test('createFeedRunner runs one job at a time and records failures', async () => {
  const { store, runs } = memoryStore()
  let release!: () => void
  const blocked = new Promise<void>((resolve) => { release = resolve })
  const runner = createFeedRunner(store, deps({ modelConfigured: () => false }))
  const original = store.listSources
  store.listSources = async () => { await blocked; return original() }
  const first = runner.start('collect', 'manual')
  assert.equal(first.started, true)
  assert.equal(runner.running(), 'collect')
  assert.equal(runner.start('pick', 'manual').started, false)
  release()
  await first.done
  assert.equal(runner.running(), null)
  assert.equal(runs[0].status, 'succeeded')
  await runner.start('pick', 'manual').done
  assert.equal(runs[1].status, 'failed')
  assert.match(runs[1].error!, /DEEPSEEK_API_KEY/)
})

test('readFeedStatus reports running job, last runs and model configuration', async () => {
  const { store } = memoryStore()
  const runner = createFeedRunner(store, deps())
  await runner.start('pick', 'manual').done
  const status = await readFeedStatus(store, runner, deps())
  assert.equal(status.running, null)
  assert.equal(status.lastPick?.status, 'succeeded')
  assert.equal(status.lastCollect, null)
  assert.equal(status.modelConfigured, true)
  assert.equal(status.autoPickHour, autoPickHour())
})

test('autoPickHour reads FEED_PICK_HOUR with a default of 8 and clamps the value', () => {
  const previous = process.env.FEED_PICK_HOUR
  try {
    delete process.env.FEED_PICK_HOUR
    assert.equal(autoPickHour(), 8)
    for (const [value, expected] of [['0', 0], ['21.5', 21], ['30', 23], ['-2', 0], ['abc', 8]] as const) {
      process.env.FEED_PICK_HOUR = value
      assert.equal(autoPickHour(), expected)
    }
  } finally {
    if (previous === undefined) delete process.env.FEED_PICK_HOUR
    else process.env.FEED_PICK_HOUR = previous
  }
})

const json = (body: unknown, method = 'POST') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

test('feed routes manage sources with target validation and dedupe', async () => {
  const { store } = memoryStore()
  const routes = createFeedRoutes(store, createFeedRunner(store, deps()), deps())
  const created = await routes.request('/sources', json({ kind: 'reddit', target: 'r/LocalLLaMA', name: 'LocalLLaMA' }))
  assert.equal(created.status, 201)
  const source = (await created.json() as { data: FeedSource }).data
  assert.deepEqual([source.target, source.weight, source.enabled], ['LocalLLaMA', 3, true])
  assert.equal((await routes.request('/sources', json({ kind: 'reddit', target: 'LocalLLaMA', name: '重复' }))).status, 200)
  const invalid = await routes.request('/sources', json({ kind: 'youtube', target: '@x', name: 'YT' }))
  assert.equal(invalid.status, 400)
  assert.match((await invalid.json() as { error: string }).error, /频道 ID/)
  assert.equal((await routes.request('/sources', json({ kind: 'nope', target: '', name: 'x' }))).status, 400)

  const patched = await routes.request(`/sources/${source.id}`, json({ enabled: false, weight: 5 }, 'PATCH'))
  assert.deepEqual(((await patched.json()) as { data: FeedSource }).data.enabled, false)
  assert.equal((await routes.request('/sources/not-a-uuid', json({ enabled: true }, 'PATCH'))).status, 404)
  assert.equal((await routes.request(`/sources/${source.id}`, json({ weight: 9 }, 'PATCH'))).status, 400)
  assert.equal((await routes.request(`/sources/${source.id}`, { method: 'DELETE' })).status, 204)
  assert.equal((await routes.request(`/sources/${source.id}`, { method: 'DELETE' })).status, 404)
})

test('feed routes list and update items', async () => {
  const { store, items } = memoryStore()
  await store.insertItems(entriesToItems({ id: randomUUID(), name: 'A', kind: 'rss' }, [entry('https://a.example.com/1'), entry('https://a.example.com/2')]))
  items[1].status = 'picked'
  const routes = createFeedRoutes(store, createFeedRunner(store, deps()), deps())
  assert.equal(((await (await routes.request('/items?status=new')).json()) as { data: FeedItem[] }).data.length, 1)
  assert.equal((await routes.request('/items?status=bad')).status, 400)
  assert.equal((await routes.request('/items?days=31')).status, 400)
  const ignored = await routes.request(`/items/${items[0].id}`, json({ status: 'ignored' }, 'PATCH'))
  assert.equal(((await ignored.json()) as { data: FeedItem }).data.status, 'ignored')
  const picked = await routes.request(`/items/${items[1].id}`, json({ status: 'ignored' }, 'PATCH'))
  assert.equal(((await picked.json()) as { data: FeedItem }).data.status, 'picked')
  assert.equal((await routes.request(`/items/${items[0].id}`, json({ status: 'picked' }, 'PATCH'))).status, 400)
  assert.equal((await routes.request(`/items/${randomUUID()}`, json({ status: 'new' }, 'PATCH'))).status, 404)
})

test('feed job routes validate preconditions, start in the background and reject concurrent jobs', async () => {
  const { store } = memoryStore()
  const noModel = createFeedRoutes(store, createFeedRunner(store, deps()), deps({ modelConfigured: () => false }))
  assert.equal((await noModel.request('/pick', { method: 'POST' })).status, 400)
  let release!: () => void
  const blocked = new Promise<void>((resolve) => { release = resolve })
  const slow = deps({ collectSource: async () => { await blocked; return [] } })
  const runner = createFeedRunner(store, slow)
  const routes = createFeedRoutes(store, runner, slow)
  assert.match(((await (await routes.request('/collect', { method: 'POST' })).json()) as { error: string }).error, /信息源/)
  await store.createSource({ kind: 'hackernews', target: '100', name: 'HN', weight: 3 })
  const started = await routes.request('/collect', { method: 'POST' })
  assert.equal(started.status, 202)
  assert.equal(((await started.json()) as { data: { running: string } }).data.running, 'collect')
  assert.equal((await routes.request('/pick', { method: 'POST' })).status, 409)
  release()
  while (runner.running()) await new Promise((resolve) => setTimeout(resolve, 5))
  const status = (await (await routes.request('/status')).json()) as { data: { lastCollect: FeedRun } }
  assert.equal(status.data.lastCollect.status, 'succeeded')
})

test('itemToTopicCreate uses the summary when available and links the original', () => {
  const topic = itemToTopicCreate({ title: 'x'.repeat(150), url: 'https://a.example.com/1', summary: '中文摘要', excerpt: 'raw', sourceName: 'HN' })
  assert.equal(topic.title.length, 100)
  assert.equal(topic.rationale, 'HN：中文摘要')
  assert.deepEqual([topic.source, topic.score, topic.sourceLinks[0].url], ['feed', null, 'https://a.example.com/1'])
  assert.equal(itemToTopicCreate({ title: 'T', url: 'https://a.example.com/1', summary: null, excerpt: 'raw', sourceName: 'HN' }).rationale, 'HN：raw')
})

test('POST /items/:id/topic creates a topic once and marks the item picked', async () => {
  const { store, items, topics } = memoryStore()
  await store.insertItems(entriesToItems({ id: randomUUID(), name: 'A', kind: 'rss' }, [entry('https://a.example.com/1', 'Item title')]))
  const routes = createFeedRoutes(store, createFeedRunner(store, deps()), deps())
  const first = await routes.request(`/items/${items[0].id}/topic`, { method: 'POST' })
  assert.equal(first.status, 201)
  const body = (await first.json()) as { data: { topicId: string; created: boolean } }
  assert.deepEqual([items[0].status, items[0].topicId, topics[0].title], ['picked', body.data.topicId, 'Item title'])
  const again = await routes.request(`/items/${items[0].id}/topic`, { method: 'POST' })
  assert.deepEqual(((await again.json()) as { data: unknown }).data, { topicId: body.data.topicId, created: false })
  assert.equal(topics.length, 1)
  assert.equal((await routes.request(`/items/${randomUUID()}/topic`, { method: 'POST' })).status, 404)
})

test('runCollect can collect a single source, including a disabled one', async () => {
  const { store, sources } = memoryStore()
  await store.createSource({ kind: 'rss', target: 'https://a.example.com', name: 'A', weight: 3 })
  await store.createSource({ kind: 'rss', target: 'https://b.example.com', name: 'B', weight: 3 })
  sources[1].enabled = false
  const seen: string[] = []
  const result = await runCollect(store, deps({ collectSource: async (source) => { seen.push(source.name); return [] } }), sources[1].id)
  assert.deepEqual(seen, ['B'])
  assert.equal(result.stats.sources, 1)
  assert.equal((await runCollect(store, deps(), randomUUID())).stats.sources, 0)
})

test('POST /sources/:id/collect starts a single-source collection and exposes it in status', async () => {
  const { store, sources } = memoryStore()
  let release!: () => void
  const blocked = new Promise<void>((resolve) => { release = resolve })
  const seen: string[] = []
  const slow = deps({ collectSource: async (source) => { seen.push(source.name); await blocked; return [] } })
  const runner = createFeedRunner(store, slow)
  const routes = createFeedRoutes(store, runner, slow)
  await store.createSource({ kind: 'rss', target: 'https://a.example.com', name: 'A', weight: 3 })
  await store.createSource({ kind: 'rss', target: 'https://b.example.com', name: 'B', weight: 3 })
  assert.equal((await routes.request(`/sources/${randomUUID()}/collect`, { method: 'POST' })).status, 404)
  assert.equal((await routes.request('/sources/bad/collect', { method: 'POST' })).status, 404)
  const started = await routes.request(`/sources/${sources[1].id}/collect`, { method: 'POST' })
  assert.equal(started.status, 202)
  const body = (await started.json()) as { data: { running: string; runningSourceId: string } }
  assert.deepEqual([body.data.running, body.data.runningSourceId], ['collect', sources[1].id])
  assert.equal((await routes.request(`/sources/${sources[0].id}/collect`, { method: 'POST' })).status, 409)
  release()
  while (runner.running()) await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(seen, ['B'])
  assert.equal(runner.runningSourceId(), null)
})

test('runCollect scores relevance with the account profile and auto-ignores items below the threshold', async () => {
  const previous = process.env.FEED_MIN_RELEVANCE
  profileText = '- 定位/赛道：AI 工具'
  try {
    delete process.env.FEED_MIN_RELEVANCE
    const { store, items } = memoryStore()
    await store.createSource({ kind: 'rss', target: 'https://a.example.com', name: 'A', weight: 3 })
    const profiles: string[] = []
    const scores: Record<string, number> = { 'Relevant': 8, 'Borderline': 4, 'Unrelated': 1 }
    const result = await runCollect(store, deps({
      collectSource: async () => [entry('https://a.example.com/1', 'Relevant'), entry('https://a.example.com/2', 'Borderline'), entry('https://a.example.com/3', 'Unrelated')],
      summarize: async (rows, profile) => { profiles.push(profile); return rows.map((row) => ({ id: row.id, summary: '摘要', tags: [], relevance: scores[row.title], relevanceReason: `理由 ${row.title}` })) },
    }))
    assert.deepEqual(profiles, ['- 定位/赛道：AI 工具'])
    assert.equal(result.stats.autoIgnored, 1)
    assert.deepEqual(items.map((item) => [item.title, item.status, item.relevance]), [['Relevant', 'new', 8], ['Borderline', 'new', 4], ['Unrelated', 'ignored', 1]])
    assert.equal(items[2].relevanceReason, '理由 Unrelated')
  } finally {
    profileText = ''
    if (previous === undefined) delete process.env.FEED_MIN_RELEVANCE
    else process.env.FEED_MIN_RELEVANCE = previous
  }
})

test('runCollect backfills relevance for summarized pending items only when a profile exists', async () => {
  const { store, items } = memoryStore()
  await store.insertItems(entriesToItems({ id: randomUUID(), name: 'A', kind: 'rss' }, [entry('https://a.example.com/1')]))
  items[0].summary = '旧摘要'
  let calls = 0
  const counting = deps({ summarize: async (rows) => { calls += 1; return rows.map((row) => ({ id: row.id, summary: '新摘要', tags: [], relevance: 6, relevanceReason: '' })) } })
  await runCollect(store, counting)
  assert.equal(calls, 0)
  profileText = '- 定位/赛道：AI 工具'
  try {
    await runCollect(store, counting)
    assert.equal(calls, 1)
    assert.deepEqual([items[0].summary, items[0].relevance], ['新摘要', 6])
    await runCollect(store, counting)
    assert.equal(calls, 1)
  } finally { profileText = '' }
})

test('minRelevance reads FEED_MIN_RELEVANCE with a default of 4 and clamps the value', () => {
  const previous = process.env.FEED_MIN_RELEVANCE
  try {
    delete process.env.FEED_MIN_RELEVANCE
    assert.equal(minRelevance(), 4)
    for (const [value, expected] of [['0', 0], ['6.9', 6], ['20', 10], ['-1', 0], ['x', 4]] as const) {
      process.env.FEED_MIN_RELEVANCE = value
      assert.equal(minRelevance(), expected)
    }
  } finally {
    if (previous === undefined) delete process.env.FEED_MIN_RELEVANCE
    else process.env.FEED_MIN_RELEVANCE = previous
  }
})
