import assert from 'node:assert/strict'
import { test } from 'node:test'
import { studioCardsRequestSchema, studioDraftSchema } from '@redscope/contracts'
import { buildCardsPrompt, generateStudioCards, maxCardAttempts, parseGeneratedCards } from './studio-cards.ts'
import { createStudioRoutes } from './content-studio.ts'

const request = studioCardsRequestSchema.parse({ kind: 'github', title: 'FanBar 管风扇', body: '我做了 FanBar，在菜单栏显示风扇转速。支持温控曲线。', tags: ['Mac工具'], ownWork: true })
const cards = {
  cover: { title: '菜单栏管 Mac 风扇', subtitle: '开源、免费', image: null },
  cards: [{ heading: '它能做什么', points: ['菜单栏显示风扇转速'], image: null }, { heading: '控制方式', points: ['支持温控曲线'], image: null }],
}

async function withModel(responder: (body: Record<string, unknown>) => Response, run: () => Promise<void>, env: Record<string, string | undefined> = { DEEPSEEK_API_KEY: 'test' }) {
  const names = ['DEEPSEEK_API_KEY', 'CONTENT_AI_API_KEY', 'CONTENT_AI_BASE_URL', 'CONTENT_AI_MODEL']
  const previous = names.map((name) => process.env[name])
  names.forEach((name) => delete process.env[name])
  for (const [key, value] of Object.entries(env)) if (value !== undefined) process.env[key] = value
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (_input, init) => responder(JSON.parse(String(init?.body)))
  try { await run() } finally {
    globalThis.fetch = originalFetch
    names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index] })
  }
}

const reply = (content: unknown, finish = 'stop') => Response.json({ choices: [{ finish_reason: finish, message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] })

test('parseGeneratedCards normalizes bullet strings and validates limits', () => {
  const parsed = parseGeneratedCards({ cover: { title: '标题' }, cards: [{ heading: 'A', points: '1. 第一点\n- 第二点\n\n' }, { heading: 'B', points: ['• 要点', '（2）另一点'] }] })
  assert.deepEqual(parsed.cover, { title: '标题', subtitle: '', image: null })
  assert.deepEqual(parsed.cards.map((card) => card.points), [['第一点', '第二点'], ['要点', '另一点']])
  assert.throws(() => parseGeneratedCards([]), /需要 JSON 对象/)
  assert.throws(() => parseGeneratedCards({ cover: { title: '标题' }, cards: [cards.cards[0]] }), /卡片：内容为空或数量不足/)
  assert.throws(() => parseGeneratedCards({ ...cards, cover: { title: '长'.repeat(25) } }), /封面 \/ 标题：超过长度或数量限制/)
  assert.throws(() => parseGeneratedCards({ cover: { title: 't' }, cards: [{ heading: 'A' }, { heading: 'B', points: ['x'] }] }), /第 1 项 \/ 要点：缺少字段/)
})

test('buildCardsPrompt grounds cards in the edited note and honors own work and account context', () => {
  const { system, user } = buildCardsPrompt(request, '账号画像：AI 内容生产工具')
  assert.match(system, /只能使用笔记正文中已有的信息/)
  assert.match(system, /不要补写正文没有的原因、动机/)
  assert.match(system, /【待补充：…】」占位要原样保留/)
  assert.match(system, /可以用第一人称/)
  assert.match(user, /素材来源：GitHub\n笔记标题：FanBar 管风扇\n笔记正文：\n我做了 FanBar/)
  assert.match(user, /话题：Mac工具/)
  assert.match(user, /账号上下文（只用于语气与措辞，不是事实来源）：\n账号画像/)
  const plain = buildCardsPrompt({ ...request, ownWork: false, tags: [] })
  assert.doesNotMatch(plain.system, /第一人称/)
  assert.doesNotMatch(plain.user, /话题|账号上下文/)
})

test('generateStudioCards sends a JSON request and returns parsed cards', async () => {
  let body: Record<string, unknown> = {}
  await withModel((sent) => { body = sent; return reply(cards) }, async () => {
    assert.deepEqual(await generateStudioCards(request), cards)
  })
  assert.equal(body.model, 'deepseek-chat')
  assert.deepEqual(body.response_format, { type: 'json_object' })
})

test('generateStudioCards retries malformed output once and reports persistent failures', async () => {
  let calls = 0
  await withModel(() => (calls += 1) === 1 ? reply('{"cover":') : reply(cards), async () => {
    assert.equal((await generateStudioCards(request)).cards.length, 2)
  })
  assert.equal(calls, 2)
  calls = 0
  await withModel(() => { calls += 1; return reply({ cover: { title: 't' }, cards: [] }) }, async () => {
    await assert.rejects(generateStudioCards(request), /卡片格式错误/)
  })
  assert.equal(calls, maxCardAttempts)
})

test('generateStudioCards does not retry missing keys, truncation or provider errors', async () => {
  await withModel(() => reply(cards), async () => { await assert.rejects(generateStudioCards(request), /DEEPSEEK_API_KEY/) }, {})
  for (const [response, pattern] of [[() => reply('', 'length'), /截断/], [() => Response.json({}, { status: 500 }), /服务请求失败/]] as const) {
    let calls = 0
    await withModel(() => { calls += 1; return response() }, async () => { await assert.rejects(generateStudioCards(request), pattern) })
    assert.equal(calls, 1)
  }
})

test('cards route validates input and passes account context', async () => {
  let userPrompt = ''
  const routes = createStudioRoutes({ loadAccountContext: async () => '账号画像：测试' })
  await withModel((sent) => { userPrompt = (sent.messages as Array<{ content: string }>)[1].content; return reply(cards) }, async () => {
    const response = await routes.request('/cards', { method: 'POST', body: JSON.stringify({ title: '标题', body: '正文' }) })
    assert.equal(response.status, 200)
    assert.deepEqual(((await response.json()) as { data: unknown }).data, cards)
  })
  assert.match(userPrompt, /账号画像：测试/)
  assert.equal((await routes.request('/cards', { method: 'POST', body: JSON.stringify({ title: '' }) })).status, 400)
  await withModel(() => Response.json({}, { status: 500 }), async () => {
    assert.equal((await routes.request('/cards', { method: 'POST', body: JSON.stringify({ title: '标题', body: '正文' }) })).status, 502)
  })
})

test('drafts default to no cards and the paper theme, and validate stored cards', () => {
  const draft = { source: { url: 'https://x.com/a/status/1', id: '1', author: 'a', text: '原文', images: [], mode: 'public', warnings: [] }, copy: { summary: 's', imageAnalysis: [], title: 't', body: 'b', tags: ['a'] }, imageMode: 'text-only', generatedAt: '2026-10-13T00:00:00.000Z' }
  const parsed = studioDraftSchema.parse(draft)
  assert.deepEqual([parsed.cards, parsed.cardTheme], [null, 'paper'])
  assert.equal(studioDraftSchema.safeParse({ ...draft, cards, cardTheme: 'ink' }).success, true)
  assert.equal(studioDraftSchema.safeParse({ ...draft, cardTheme: 'neon' }).success, false)
})
