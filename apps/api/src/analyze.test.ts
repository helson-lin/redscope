import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentItemSchema, type AccountProfile, type ContentItem } from '@redscope/contracts'
import { analyzeContentItem, buildAnalyzePrompt, maxAnalyzeAttempts, maxContextTitles } from './analyze.ts'

const now = new Date('2026-10-13T00:00:00Z')

function note(id: string, views: number): ContentItem {
  return contentItemSchema.parse({
    id, title: `笔记${id}`, publishedAt: '2026-09-01T00:00:00.000Z', contentType: '视频', impressions: views * 10, views,
    coverClickRate: 8, likes: 10, comments: 1, favorites: 5, followersGained: 2, shares: 1, averageWatchSeconds: 15, danmaku: 0,
  })
}

const items = [note('t', 400), note('a', 100), note('b', 200), note('c', 300), note('viral', 90000)]
const profile: AccountProfile = {
  positioning: 'AI 工具测评', audience: '职场新人', goal: 'followers', stage: '', contentPillars: ['工具测评', '效率教程'],
  persona: '', avoid: '不接医美广告', benchmarkAccounts: '', updatedAt: null,
}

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
  topicSuggestions: [{ title: '工具横评', pillar: '工具测评' }, { title: '闲聊', pillar: '杂谈' }], tags: ['工具测评', '杂谈'],
}

test('buildAnalyzePrompt uses median benchmarks, profile, goal focus, note detail and pillar tag rules', () => {
  const prompt = buildAnalyzePrompt(items[0], items, {
    now, profile, noteDetail: { importId: 'd', importedAt: now.toISOString(), metrics: { completionRate: 32, exitRate2s: 41 } },
  })
  assert.match(prompt, /中位数 250/)
  assert.doesNotMatch(prompt, /平均观看/)
  assert.match(prompt, /定位\/赛道：AI 工具测评/)
  assert.match(prompt, /账号目标是涨粉/)
  assert.match(prompt, /完播率\(%\)：32/)
  assert.match(prompt, /tags 只能从账号内容支柱中选 1-2 个：「工具测评」「效率教程」/)
  assert.match(prompt, /pillar（所属内容支柱/)
})

test('buildAnalyzePrompt degrades gracefully without profile or note detail', () => {
  const prompt = buildAnalyzePrompt(items[0], items, { now })
  assert.match(prompt, /尚未填写账号画像/)
  assert.match(prompt, /暂无单篇数据明细/)
  assert.match(prompt, /tags 给 2-4 个选题类型标签/)
  assert.doesNotMatch(prompt, /账号目标是/)
  assert.doesNotMatch(prompt, /pillar/)
})

test('analyzeContentItem sends a low-temperature JSON request and constrains tags to pillars', async () => {
  await withDeepSeek(validReply, async (requests) => {
    const result = await analyzeContentItem(items[0], items, { now, profile })
    assert.deepEqual(result.tags, ['工具测评'])
    assert.deepEqual(result.topicSuggestions, [{ title: '工具横评', pillar: '工具测评' }, { title: '闲聊' }])
    assert.equal(requests[0].temperature, 0.2)
    assert.deepEqual(requests[0].response_format, { type: 'json_object' })
  })
  await withDeepSeek(validReply, async () => {
    assert.deepEqual((await analyzeContentItem(items[0], items)).tags, ['工具测评', '杂谈'])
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

test('buildAnalyzePrompt lists the account\'s other titles by views and keeps suggestions on the note\'s real subject', () => {
  const prompt = buildAnalyzePrompt(items[2], items, { now, profile })
  const section = prompt.split('账号其他笔记的标题')[1].split('要求：')[0]
  assert.deepEqual(section.match(/《[^》]+》/g), ['《笔记viral》', '《笔记t》', '《笔记c》', '《笔记a》'])
  assert.match(prompt, /专有名词.*不要猜测它的用途或品类/)
  assert.match(prompt, /账号画像与实际内容方向不一致，建议更新账号画像/)
  assert.match(prompt, /必须围绕本篇的实际主题.*不能把主题改造成别的领域/)
  assert.doesNotMatch(prompt, /需落在账号定位与内容支柱内/)
  const many = Array.from({ length: 30 }, (_, index) => note(`n${index}`, index))
  const capped = buildAnalyzePrompt(many[0], many, { now }).split('账号其他笔记的标题')[1].split('要求：')[0]
  assert.equal(capped.match(/《/g)?.length, maxContextTitles)
  assert.match(buildAnalyzePrompt(items[0], [items[0]], { now }), /暂无其他笔记/)
})

test('analyzeContentItem retries malformed output once and does not retry HTTP errors', async () => {
  const originalFetch = globalThis.fetch
  const originalKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-key'
  let calls = 0
  try {
    globalThis.fetch = async () => Response.json({ choices: [{ message: { content: (calls += 1) === 1 ? '{"summary":' : JSON.stringify(validReply) } }] })
    assert.equal((await analyzeContentItem(items[0], items)).summary, validReply.summary)
    assert.equal(calls, 2)

    calls = 0
    globalThis.fetch = async () => { calls += 1; return Response.json({ choices: [{ message: { content: '' } }] }) }
    await assert.rejects(analyzeContentItem(items[0], items), /内容为空/)
    assert.equal(calls, maxAnalyzeAttempts)

    calls = 0
    globalThis.fetch = async () => { calls += 1; return new Response('busy', { status: 503 }) }
    await assert.rejects(analyzeContentItem(items[0], items), /503/)
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = originalKey
  }
})
