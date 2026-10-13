import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AccountProfile, TrackedDraft } from '@redscope/contracts'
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

test('buildStudioAccountContext lists published studio drafts with their traits and percentiles', () => {
  const tracked = (title: string, extra: Partial<TrackedDraft>): TrackedDraft => ({
    id: '00000000-0000-4000-8000-000000000001', title, sourceKind: 'github', sourceTitle: '', sourceUrl: '', ownWork: true, hasCards: true, topicId: null,
    status: 'linked', linkMethod: 'exact', linkScore: 1, sourceItemId: 'n1', rejectedItemIds: [], exportedAt: now.toISOString(), linkedAt: now.toISOString(), createdAt: now.toISOString(), updatedAt: now.toISOString(),
    note: { sourceItemId: 'n1', title, publishedAt: now.toISOString(), ageDays: 3, views: 100, likes: 1, comments: 0, favorites: 0, shares: 0, followersGained: 0, engagementRate: 1, viewsPercentile: 80, engagementPercentile: null },
    ...extra,
  })
  const text = buildStudioAccountContext(null, [], now, [tracked('FanBar 发布', {}), tracked('待发布', { status: 'pending', note: null })])
  assert.match(text, /内容工坊生成并已发布的笔记表现/)
  assert.match(text, /- 《FanBar 发布》｜GitHub · 自己的作品 · 带卡片｜发布 3 天｜观看 P80，互动率 同类不足/)
  assert.doesNotMatch(text, /待发布/)
  assert.equal(buildStudioAccountContext(null, [], now, [tracked('x', { note: null })]), '')
})
