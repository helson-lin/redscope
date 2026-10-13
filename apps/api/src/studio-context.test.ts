import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AccountProfile } from '@redscope/contracts'
import type { BenchmarkItem } from './content-benchmark.ts'
import { buildStudioAccountContext, maxReferenceTitles, pickTopPerformers } from './studio-context.ts'

const now = new Date('2026-10-13T00:00:00Z')
const profile: AccountProfile = {
  positioning: 'AI 内容生产工具', audience: '', goal: null, stage: '', contentPillars: [], persona: '', avoid: '', benchmarkAccounts: '', updatedAt: null,
}

function note(id: string, views: number, tags: string[] = [], contentType = '图文'): BenchmarkItem {
  return {
    id, title: `标题${id}`, publishedAt: '2026-09-13T00:00:00.000Z', contentType, impressions: views * 10, views, coverClickRate: 8,
    likes: views / 10, comments: 1, favorites: 2, shares: 0, followersGained: 1, averageWatchSeconds: 0, tags,
  }
}

test('pickTopPerformers returns only top-quartile notes within their type, best first', () => {
  const items = Array.from({ length: 8 }, (_, index) => note(String(index), (index + 1) * 100))
  assert.deepEqual(pickTopPerformers(items, now).map((item) => item.id), ['7', '6'])
  assert.deepEqual(pickTopPerformers(items.slice(0, 3), now), [])
  const many = Array.from({ length: 40 }, (_, index) => note(String(index), (index + 1) * 100))
  assert.equal(pickTopPerformers(many, now).length, maxReferenceTitles)
})

test('buildStudioAccountContext combines profile, reference titles and tag medians', () => {
  const items = [
    note('a', 100, ['教程']), note('b', 120, ['教程']), note('c', 110, ['教程']),
    note('d', 900, ['测评']), note('e', 800, ['测评']), note('f', 850, ['测评']),
  ]
  const text = buildStudioAccountContext(profile, items, now)
  assert.match(text, /^账号画像：\n- 定位\/赛道：AI 内容生产工具/)
  assert.match(text, /- 《标题d》（测评）/)
  assert.match(text, /观看中位数（由高到低）：测评 850、教程 110/)
})

test('buildStudioAccountContext is empty without a profile or enough data', () => {
  assert.equal(buildStudioAccountContext(null, [], now), '')
  assert.equal(buildStudioAccountContext({ ...profile, positioning: '' }, [note('a', 1)], now), '')
  assert.doesNotMatch(buildStudioAccountContext(profile, [], now), /高表现/)
})
