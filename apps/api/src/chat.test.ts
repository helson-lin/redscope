import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSystemPrompt, chatRequestSchema, chatWithAccountStream, readDeepSeekStream } from './chat.ts'
import { curlWebPage, userProvidedUrls } from './web-tool.ts'

function chunks(parts: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(part)
      controller.close()
    },
  })
}

test('parses split SSE events and UTF-8 characters', async () => {
  const data = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: {"choices":[{"delta":{"content":"，世界"}}]}\n\ndata: [DONE]\n\n')
  const stream = chunks([data.slice(0, 41), data.slice(41, 47), data.slice(47, 81), data.slice(81)])
  const pieces: string[] = []
  for await (const piece of readDeepSeekStream(stream)) pieces.push(piece)
  assert.deepEqual(pieces, ['你好', '，世界'])
})

test('rejects an interrupted stream', async () => {
  const stream = chunks([new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n')])
  await assert.rejects(async () => {
    for await (const _piece of readDeepSeekStream(stream)) { /* consume */ }
  }, /意外中断/)
})

test('rejects an empty response', async () => {
  const stream = chunks([new TextEncoder().encode('data: [DONE]\n\n')])
  await assert.rejects(async () => {
    for await (const _piece of readDeepSeekStream(stream)) { /* consume */ }
  }, /内容为空/)
})

test('forwards provider deltas as browser SSE events', async () => {
  const originalFetch = globalThis.fetch
  const originalKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-key'
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { stream?: boolean }
    assert.equal(request.stream, true)
    return new Response(chunks([new TextEncoder().encode('data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: [DONE]\n\n')]))
  }

  try {
    const input = chatRequestSchema.parse({ messages: [{ role: 'user', content: '你好' }] })
    const result = await chatWithAccountStream(input)
    const output = await new Response(result).text()
    assert.match(output, /event: delta\ndata: \{"content":"你好"\}/)
    assert.match(output, /event: done\ndata: \{\}/)
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = originalKey
  }
})

test('calls the isolated web reader for a user-provided URL and streams the answer', async () => {
  const originalFetch = globalThis.fetch
  const originalKey = process.env.DEEPSEEK_API_KEY
  const originalSandbox = process.env.WEB_SANDBOX_URL
  process.env.DEEPSEEK_API_KEY = 'test-key'
  process.env.WEB_SANDBOX_URL = 'http://web-sandbox:8788'
  let completions = 0
  let sandboxCalls = 0
  globalThis.fetch = async (request, init) => {
    const url = String(request)
    if (url.endsWith('/fetch')) {
      sandboxCalls += 1
      assert.equal(JSON.parse(String(init?.body)).url, 'https://example.com/article')
      return Response.json({ url: 'https://example.com/article', title: 'Article', content: 'The result is 23%.' })
    }
    completions += 1
    const body = JSON.parse(String(init?.body)) as { tools?: unknown[]; messages: Array<{ role: string }> }
    if (completions === 1) {
      assert.equal(body.tools?.length, 1)
      return new Response(chunks([new TextEncoder().encode(
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"curl_web_page","arguments":"{\\"url\\":\\"https://example.com/article\\"}"}}]}}]}\n\ndata: [DONE]\n\n',
      )]))
    }
    assert.equal(body.messages.at(-1)?.role, 'tool')
    assert.equal(body.tools, undefined)
    return new Response(chunks([new TextEncoder().encode('data: {"choices":[{"delta":{"content":"网页显示增长 23%。"}}]}\n\ndata: [DONE]\n\n')]))
  }

  try {
    const input = chatRequestSchema.parse({ messages: [{ role: 'user', content: '总结 https://example.com/article' }] })
    const result = await chatWithAccountStream(input)
    const output = await new Response(result).text()
    assert.match(output, /网页显示增长 23%/)
    assert.equal(completions, 2)
    assert.equal(sandboxCalls, 1)
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = originalKey
    if (originalSandbox === undefined) delete process.env.WEB_SANDBOX_URL
    else process.env.WEB_SANDBOX_URL = originalSandbox
  }
})

test('does not fetch a URL invented by the model', async () => {
  const allowed = userProvidedUrls([{ role: 'user', content: '阅读 https://example.com/article' }])
  assert.deepEqual(await curlWebPage('http://localhost:8787/api/health', allowed, new AbortController().signal), {
    error: '只能读取用户在对话中明确提供的网页 URL',
  })
})

test('requires a web tool call when the latest user message contains a URL', async () => {
  const originalFetch = globalThis.fetch
  const originalKey = process.env.DEEPSEEK_API_KEY
  const originalSandbox = process.env.WEB_SANDBOX_URL
  process.env.DEEPSEEK_API_KEY = 'test-key'
  process.env.WEB_SANDBOX_URL = 'http://web-sandbox:8788'
  let choice: unknown
  globalThis.fetch = async (_request, init) => {
    const body = JSON.parse(String(init?.body)) as { tool_choice?: unknown }
    choice = body.tool_choice
    return new Response(chunks([new TextEncoder().encode('data: {"choices":[{"delta":{"content":"done"}}]}\n\ndata: [DONE]\n\n')]))
  }
  try {
    const input = chatRequestSchema.parse({ messages: [
      { role: 'user', content: 'https://beui.dev/components/blocks/morphing-tabs' },
      { role: 'assistant', content: '抓取失败，我无法读取该页面。' },
      { role: 'user', content: '请再读取 https://beui.dev/components/blocks/morphing-tabs' },
    ] })
    await new Response(await chatWithAccountStream(input)).text()
    assert.deepEqual(choice, { type: 'function', function: { name: 'curl_web_page' } })
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = originalKey
    if (originalSandbox === undefined) delete process.env.WEB_SANDBOX_URL
    else process.env.WEB_SANDBOX_URL = originalSandbox
  }
})

const promptItem = (id: string, views: number, tags: string[] = []) => ({
  id, title: `笔记${id}`, publishedAt: '2026-09-13T00:00:00.000Z', contentType: '视频', impressions: views * 10, views,
  coverClickRate: 8, likes: 10, comments: 1, favorites: 5, shares: 1, followersGained: 2, averageWatchSeconds: 0, tags,
})

test('system prompt carries precomputed account benchmarks, selected-note comparison and profile', () => {
  const input = chatRequestSchema.parse({
    messages: [{ role: 'user', content: '这篇怎么样' }],
    contentItems: [promptItem('a', 100, ['教程']), promptItem('b', 200, ['教程']), promptItem('c', 300), promptItem('d', 400)],
    selectedItemIds: ['d'],
  })
  const prompt = buildSystemPrompt(input, {
    positioning: 'AI 工具测评', audience: '', goal: 'engagement', stage: '', contentPillars: ['教程'], persona: '', avoid: '', benchmarkAccounts: '', updatedAt: null,
  }, new Date('2026-10-13T00:00:00Z'))
  assert.match(prompt, /定位\/赛道：AI 工具测评/)
  assert.match(prompt, /账号目标是互动与种草/)
  assert.match(prompt, /实际内容方向明显不一致时，以实际内容为准给建议，并提醒用户更新账号画像/)
  assert.match(prompt, /- 视频（4 篇）：观看中位数 250/)
  assert.match(prompt, /\[d\] 笔记d \| 视频 \| 发布 30 天/)
  assert.match(prompt, /《笔记d》\n对比口径：比较当前累计值/)
  assert.doesNotMatch(prompt, /"impressions"/)
})

test('system prompt handles empty accounts and a missing profile', () => {
  const prompt = buildSystemPrompt(chatRequestSchema.parse({ messages: [{ role: 'user', content: '你好' }] }), null)
  assert.match(prompt, /尚未填写账号画像/)
  assert.match(prompt, /暂无账号级数据/)
  assert.match(prompt, /暂无已导入内容/)
  assert.match(prompt, /未选择具体视频/)
})
