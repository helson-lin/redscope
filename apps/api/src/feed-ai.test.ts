import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { topicCreateSchema } from '@redscope/contracts'
import { buildPickPrompt, buildSummaryPrompt, computePickScore, maxPickedTopics, parsePickedTopics, parseSummaries, pickFeedTopics, pickToTopicCreate, summarizeFeedItems, summaryBatchSize, type PickCandidate } from './feed-ai.ts'

const env = { ...process.env }
const realFetch = globalThis.fetch
afterEach(() => { process.env = { ...env }; globalThis.fetch = realFetch })

function mockModel(contents: unknown[]) {
  process.env.DEEPSEEK_API_KEY = 'test-key'
  delete process.env.CONTENT_AI_API_KEY
  const bodies: Array<{ messages: Array<{ content: string }> }> = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)))
    const content = contents.shift()
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }))
  }) as typeof fetch
  return bodies
}

const candidates: PickCandidate[] = [
  { id: 'id-1', title: 'MCP spec update', url: 'https://a.example.com/1', summary: 'MCP 新版规范', sourceName: 'HN', weight: 4 },
  { id: 'id-2', title: 'MCP SDK release', url: 'https://b.example.com/2', summary: 'SDK 发布', sourceName: 'GitHub', weight: 3 },
  { id: 'id-3', title: 'Funding round', url: 'https://c.example.com/3', summary: '融资', sourceName: 'RSS', weight: 1 },
]

test('buildSummaryPrompt numbers items and marks missing excerpts', () => {
  const { system, user } = buildSummaryPrompt([{ id: 'x', title: 'A', excerpt: '', sourceName: 'HN' }, { id: 'y', title: 'B', excerpt: 'body', sourceName: 'RSS' }])
  assert.match(system, /只输出 JSON/)
  assert.match(user, /\[n1\] 来源：HN\n标题：A\n正文摘录：（无）/)
  assert.match(user, /\[n2\] 来源：RSS/)
})

test('parseSummaries maps numbers back to ids and drops invalid or duplicate entries', () => {
  const result = parseSummaries({ items: [
    { id: 'n2', summary: '  第二条 ', tags: ['AI', 'AI', '超长的标签名称超过十二个字符了吧', '', 'MCP'] },
    { id: 'n9', summary: '不存在' },
    { id: 'n1', summary: '' },
    { id: 'n2', summary: '重复' },
  ] }, ['a', 'b'])
  assert.deepEqual(result, [{ id: 'b', summary: '第二条', tags: ['AI', '超长的标签名称超过十二个', 'MCP'], relevance: null, relevanceReason: '' }])
  assert.deepEqual(parseSummaries(null, ['a']), [])
})

test('summarizeFeedItems batches requests and skips batches with invalid JSON', async () => {
  const items = Array.from({ length: summaryBatchSize + 2 }, (_, index) => ({ id: `i${index}`, title: `T${index}`, excerpt: '', sourceName: 'S' }))
  const bodies = mockModel([{ items: [{ id: 'n1', summary: '摘要一', tags: [] }] }, 'not json'])
  const result = await summarizeFeedItems(items)
  assert.equal(bodies.length, 2)
  assert.deepEqual(result, [{ id: 'i0', summary: '摘要一', tags: [], relevance: null, relevanceReason: '' }])
})

test('summarizeFeedItems requires a configured model', async () => {
  delete process.env.DEEPSEEK_API_KEY; delete process.env.CONTENT_AI_API_KEY
  await assert.rejects(summarizeFeedItems([{ id: 'a', title: 'T', excerpt: '', sourceName: 'S' }]), /DEEPSEEK_API_KEY/)
})

test('computePickScore applies the fixed weights and clamps inputs', () => {
  assert.equal(computePickScore({ novelty: 10, relevance: 10, actionability: 10, differentiation: 10, history: 10 }), 100)
  assert.equal(computePickScore({ novelty: 8, relevance: 9, actionability: 7, differentiation: 6, history: 5 }), 75)
  assert.equal(computePickScore({ novelty: 99, relevance: -3, actionability: 'x' }), 30)
})

test('buildPickPrompt includes the account context, recent topics and weighted candidates', () => {
  const { system, user } = buildPickPrompt(candidates, { accountContext: '账号画像：AI 开发者', recentTopics: ['旧选题'], pillars: ['工具测评'] })
  assert.match(system, new RegExp(`最多 ${maxPickedTopics} 个`))
  assert.match(system, /纯融资/)
  assert.match(user, /账号画像：AI 开发者/)
  assert.match(user, /- 旧选题/)
  assert.match(user, /\[c1\] HN（权重 4）/)
  assert.match(buildPickPrompt(candidates, { accountContext: '', recentTopics: [], pillars: [] }).user, /尚未填写账号画像[\s\S]*（未设置）[\s\S]*（无）/)
})

test('parsePickedTopics resolves sources, validates pillars, scores server-side and sorts', () => {
  const picks = parsePickedTopics({ topics: [
    { title: '低分', source_ids: ['c3'], scores: { novelty: 1 } },
    { title: 'MCP 落地指南', why_now: '新规范发布', target_reader: '独立开发者', user_value: '少踩坑', angle: '选型', pillar: '工具测评', risk: '国内可用性', source_ids: ['c1', 'c2', 'c1', 'c99'], scores: { novelty: 9, relevance: 9, actionability: 8, differentiation: 7, history: 5 } },
    { title: '无来源', source_ids: ['c42'] },
    { title: '', source_ids: ['c1'] },
    { title: '未知支柱', pillar: '不存在', source_ids: ['c2'], scores: {} },
  ] }, candidates.map((item) => item.id), ['工具测评'])
  assert.deepEqual(picks.map((pick) => pick.title), ['MCP 落地指南', '低分', '未知支柱'])
  assert.deepEqual(picks[0].itemIds, ['id-1', 'id-2'])
  assert.equal(picks[0].score, 81)
  assert.equal(picks[0].pillar, '工具测评')
  assert.equal(picks[2].pillar, null)
  assert.deepEqual(parsePickedTopics({ topics: 'x' }, [], []), [])
})

test('pickToTopicCreate builds a valid feed topic with links, rationale and risk note', () => {
  const [pick] = parsePickedTopics({ topics: [{ title: 'MCP 落地指南', why_now: '新规范发布', target_reader: '独立开发者', user_value: '少踩坑', angle: '选型', risk: '国内可用性', source_ids: ['c1', 'c2'], scores: { novelty: 9, relevance: 9, actionability: 8, differentiation: 7, history: 5 } }] }, candidates.map((item) => item.id), [])
  const topic = pickToTopicCreate(pick, candidates)
  assert.ok(topicCreateSchema.safeParse(topic).success)
  assert.equal(topic.source, 'feed')
  assert.equal(topic.score, 81)
  assert.deepEqual(topic.sourceLinks, [{ title: 'MCP spec update', url: 'https://a.example.com/1' }, { title: 'MCP SDK release', url: 'https://b.example.com/2' }])
  assert.match(topic.rationale, /^为什么是现在：新规范发布\n目标读者：独立开发者\n读者收获：少踩坑\n评分：信息增量 9/)
  assert.equal(topic.note, '需核实：国内可用性')
  assert.equal(pickToTopicCreate({ ...pick, risk: '' }, candidates).note, '')
})

test('pickFeedTopics sends one request and parses the result', async () => {
  const bodies = mockModel([{ topics: [{ title: 'MCP 落地指南', source_ids: ['c1'], scores: { novelty: 5 } }] }])
  const picks = await pickFeedTopics(candidates, { accountContext: '', recentTopics: [], pillars: [] })
  assert.equal(bodies.length, 1)
  assert.equal(picks[0].itemIds[0], 'id-1')
  mockModel(['oops'])
  await assert.rejects(pickFeedTopics(candidates, { accountContext: '', recentTopics: [], pillars: [] }), /不是有效的 JSON/)
})

test('buildSummaryPrompt asks for relevance only when an account profile is given', () => {
  const items = [{ id: 'x', title: 'A', excerpt: 'body', sourceName: 'HN' }]
  assert.doesNotMatch(buildSummaryPrompt(items).system, /relevance/)
  const { system } = buildSummaryPrompt(items, '- 定位/赛道：AI 工具')
  assert.match(system, /relevance：/)
  assert.match(system, /账号画像：\n- 定位\/赛道：AI 工具/)
  assert.match(system, /"relevance":0,"relevance_reason":""/)
})

test('parseSummaries reads, rounds and clamps relevance when requested', () => {
  const value = { items: [
    { id: 'n1', summary: 'a', relevance: 7.6, relevance_reason: '贴合定位' },
    { id: 'n2', summary: 'b', relevance: 42 },
    { id: 'n3', summary: 'c', relevance: 'high' },
    { id: 'n4', summary: 'd' },
  ] }
  const parsed = parseSummaries(value, ['a', 'b', 'c', 'd'], true)
  assert.deepEqual(parsed.map((item) => [item.relevance, item.relevanceReason]), [[8, '贴合定位'], [10, ''], [null, ''], [null, '']])
  assert.ok(parseSummaries(value, ['a', 'b', 'c', 'd']).every((item) => item.relevance === null))
})

test('summarizeFeedItems passes the profile into the prompt and parses relevance', async () => {
  const bodies = mockModel([{ items: [{ id: 'n1', summary: '摘要', tags: [], relevance: 2, relevance_reason: '无关' }] }])
  const result = await summarizeFeedItems([{ id: 'i0', title: 'T', excerpt: '', sourceName: 'S' }], '- 定位/赛道：AI 工具')
  assert.match(bodies[0].messages[0].content, /AI 工具/)
  assert.deepEqual(result, [{ id: 'i0', summary: '摘要', tags: [], relevance: 2, relevanceReason: '无关' }])
})
