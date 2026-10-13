import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentItemSchema, type ContentItem } from '@redscope/contracts'
import { analyzeContentItem, buildAnalyzePrompt } from './analyze.ts'

const now = new Date('2026-10-13T00:00:00Z')

function note(id: string, views: number): ContentItem {
  return contentItemSchema.parse({
    id, title: `笔记${id}`, publishedAt: '2026-09-01T00:00:00.000Z', contentType: '视频', impressions: views * 10, views,
    coverClickRate: 8, likes: 10, comments: 1, favorites: 5, followersGained: 2, shares: 1, averageWatchSeconds: 15, danmaku: 0,
  })
}

const items = [note('t', 400), note('a', 100), note('b', 200), note('c', 300), note('viral', 90000)]

async function withDeepSeek(reply: unknown, run: (requests: Array<Record<string, unknown>>) => Promise<void>) {
  const originalFetch = globalThis.fetch
  const originalKey = process.env.DEEPSEEK_API_KEY
  const requests: Array<Record<string, unknown>> = []
  process.env.DEEPSEEK_API_KEY = 'test-key'
  globalThis.fetch = async (_input, init) => {
    requests.push(JSON.parse(String(init?.body)))
    return Response.json({ choices: [{ message: { content: typeof reply === 'string' ? reply : JSON.stringify(reply) } }] })
  }
  try { await run(requests) } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = originalKey
  }
}

const validReply = {
  summary: '观看高于同类中位数', strengths: ['观看 P75 以上'], issues: [], titleAdvice: '加入具体工具名',
  topicSuggestions: [{ title: '工具横评' }], tags: ['工具测评', '杂谈'],
}

test('buildAnalyzePrompt uses median benchmarks and note detail instead of batch averages', () => {
  const prompt = buildAnalyzePrompt(items[0], items, {
    now, noteDetail: { importId: 'd', importedAt: now.toISOString(), metrics: { completionRate: 32, exitRate2s: 41 } },
  })
  assert.match(prompt, /中位数 250/)
  assert.doesNotMatch(prompt, /平均观看/)
  assert.match(prompt, /完播率\(%\)：32/)
  assert.match(prompt, /tags 给 2-4 个选题类型标签/)
})

test('buildAnalyzePrompt degrades gracefully without note detail', () => {
  const prompt = buildAnalyzePrompt(items[0], items, { now })
  assert.match(prompt, /暂无单篇数据明细/)
  assert.match(prompt, /对比口径：比较当前累计值/)
})

test('analyzeContentItem sends a low-temperature JSON request', async () => {
  await withDeepSeek(validReply, async (requests) => {
    const result = await analyzeContentItem(items[0], items, { now })
    assert.deepEqual(result.tags, ['工具测评', '杂谈'])
    assert.equal(requests[0].temperature, 0.2)
    assert.deepEqual(requests[0].response_format, { type: 'json_object' })
  })
})

test('analyzeContentItem rejects missing keys, invalid JSON and malformed output', async () => {
  const originalKey = process.env.DEEPSEEK_API_KEY
  delete process.env.DEEPSEEK_API_KEY
  try { await assert.rejects(analyzeContentItem(items[0], items), /未配置 DEEPSEEK_API_KEY/) } finally {
    if (originalKey !== undefined) process.env.DEEPSEEK_API_KEY = originalKey
  }
  await withDeepSeek('not json', async () => {
    await assert.rejects(analyzeContentItem(items[0], items), /不是有效的 JSON/)
  })
  await withDeepSeek({ ...validReply, topicSuggestions: [] }, async () => {
    await assert.rejects(analyzeContentItem(items[0], items), /格式不符合预期/)
  })
})
