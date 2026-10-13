import assert from 'node:assert/strict'
import { test } from 'node:test'
import { completionFailure, readJson, studioTextModel } from './studio-model.ts'

function withEnv(env: Record<string, string | undefined>, run: () => void) {
  const names = ['DEEPSEEK_API_KEY', 'CONTENT_AI_API_KEY', 'CONTENT_AI_BASE_URL', 'CONTENT_AI_MODEL']
  const previous = names.map((name) => process.env[name])
  names.forEach((name) => delete process.env[name])
  for (const [key, value] of Object.entries(env)) if (value !== undefined) process.env[key] = value
  try { run() } finally { names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index] }) }
}

test('studioTextModel prefers a compatible provider and falls back to DeepSeek', () => {
  withEnv({ DEEPSEEK_API_KEY: 'ds' }, () => assert.deepEqual(studioTextModel(), { key: 'ds', endpoint: 'https://api.deepseek.com', model: 'deepseek-chat', compatible: false }))
  withEnv({ CONTENT_AI_API_KEY: 'c', CONTENT_AI_BASE_URL: 'https://llm.example/v1/', CONTENT_AI_MODEL: 'm' }, () => assert.deepEqual(studioTextModel(), { key: 'c', endpoint: 'https://llm.example/v1', model: 'm', compatible: true }))
  withEnv({}, () => assert.equal(studioTextModel().key, ''))
})

test('readJson parses bounded responses and reports status, empty and oversized bodies', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async (_input, init) => { assert.equal(init?.redirect, 'error'); return Response.json({ ok: true }) }
    assert.deepEqual(await readJson('https://api.example'), { ok: true })
    globalThis.fetch = async () => new Response('x', { status: 429 })
    await assert.rejects(readJson('https://api.example'), (error: Error & { status?: number }) => error.status === 429)
    globalThis.fetch = async () => new Response(null)
    await assert.rejects(readJson('https://api.example'), /为空/)
    globalThis.fetch = async () => new Response('a'.repeat(2_000_001))
    await assert.rejects(readJson('https://api.example'), /过大/)
  } finally { globalThis.fetch = original }
})

test('completionFailure maps statuses, timeouts and DNS failures without leaking upstream text', () => {
  assert.match(completionFailure({ status: 401 }, false).message, /认证失败/)
  assert.match(completionFailure({ status: 418 }, true).message, /图片分析请求失败（HTTP 418）.*本次没有生成文字替代稿/)
  assert.match(completionFailure({ name: 'TimeoutError' }, false).message, /内容生成请求超时/)
  assert.match(completionFailure({ cause: { code: 'ENOTFOUND' } }, false).message, /DNS/)
  assert.match(completionFailure(new Error('secret upstream'), false).message, /^内容生成服务请求失败/)
})
