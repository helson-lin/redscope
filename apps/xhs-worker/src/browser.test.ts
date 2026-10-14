import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isLoginUrl, shouldBlockRequest } from './browser.ts'

test('shouldBlockRequest blocks only video and audio requests', () => {
  assert.equal(shouldBlockRequest('media'), true)
  for (const type of ['document', 'script', 'stylesheet', 'image', 'font', 'xhr', 'fetch', 'websocket', 'other']) {
    assert.equal(shouldBlockRequest(type), false, type)
  }
})

test('isLoginUrl recognizes creator login paths', () => {
  assert.equal(isLoginUrl('https://creator.xiaohongshu.com/login'), true)
  assert.equal(isLoginUrl('https://creator.xiaohongshu.com/login?redirect=%2Fnew%2Fhome'), true)
  assert.equal(isLoginUrl('https://creator.xiaohongshu.com/new/home'), false)
})
