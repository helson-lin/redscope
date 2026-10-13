import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fetchAccountProfile, updateAccountProfile } from './import-api.ts'

const profile = {
  positioning: 'AI 工具测评', audience: '', goal: 'followers', stage: '', contentPillars: ['测评'], persona: '', avoid: '', benchmarkAccounts: '', updatedAt: '2026-10-13T00:00:00.000Z',
}

async function withFetch(fetcher: typeof fetch, run: () => Promise<void>) {
  const original = globalThis.fetch
  globalThis.fetch = fetcher
  try { await run() } finally { globalThis.fetch = original }
}

test('fetchAccountProfile parses the profile payload', async () => {
  await withFetch(async (input) => {
    assert.equal(input, '/api/account-profile')
    return Response.json({ data: profile })
  }, async () => {
    assert.deepEqual(await fetchAccountProfile(), profile)
  })
})

test('updateAccountProfile PATCHes the partial update and returns the saved profile', async () => {
  await withFetch(async (input, init) => {
    assert.equal(input, '/api/account-profile')
    assert.equal(init?.method, 'PATCH')
    assert.deepEqual(JSON.parse(String(init?.body)), { contentPillars: ['测评'] })
    return Response.json({ data: profile })
  }, async () => {
    assert.deepEqual((await updateAccountProfile({ contentPillars: ['测评'] })).contentPillars, ['测评'])
  })
})

test('account profile requests surface server errors and reject malformed payloads', async () => {
  await withFetch(async () => Response.json({ error: '账号画像格式不正确' }, { status: 400 }), async () => {
    await assert.rejects(updateAccountProfile({ positioning: 'x' }), /账号画像格式不正确/)
  })
  await withFetch(async () => Response.json({ data: { positioning: 1 } }), async () => {
    await assert.rejects(fetchAccountProfile())
  })
})
