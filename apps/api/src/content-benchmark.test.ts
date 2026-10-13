import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ContentItemGrowth } from '@redscope/contracts'
import {
  ageInDays, buildAccountBenchmark, buildContentBenchmark, compareToPeers, formatAccountBenchmarkForPrompt,
  formatBenchmarkForPrompt, median, percentileRank, quantile, withDerivedRates, type BenchmarkItem,
} from './content-benchmark.ts'

const now = new Date('2026-10-13T00:00:00Z')
const day = 24 * 60 * 60 * 1000

function note(id: string, views: number, overrides: Partial<BenchmarkItem> = {}): BenchmarkItem {
  return {
    id, title: `笔记${id}`, publishedAt: new Date(now.getTime() - 30 * day).toISOString(), contentType: '视频',
    impressions: views * 10, views, coverClickRate: 10, likes: views / 10, comments: 0, favorites: views / 20, shares: 0,
    followersGained: views / 100, averageWatchSeconds: 20, tags: [], ...overrides,
  }
}

function growth(id: string, window: 7 | 14 | 30, views: number | null, estimated = false): ContentItemGrowth {
  const milestone = (days: number) => days === window && views !== null
    ? { status: 'ok' as const, estimated, values: { impressions: views * 10, views, coverClickRate: 10, likes: views / 10, comments: 0, favorites: 0, shares: 0, followersGained: 1 } }
    : { status: 'missing' as const }
  return { id, milestones: { 7: milestone(7), 14: milestone(14), 30: milestone(30) } }
}

test('median and quantile interpolate and ignore input order', () => {
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([4, 1, 3, 2]), 2.5)
  assert.equal(quantile([1, 2, 3, 4, 5], 0.25), 2)
  assert.equal(median([]), null)
  assert.throws(() => quantile([1], 1.5), RangeError)
})

test('percentileRank counts ties as half and handles empty groups', () => {
  assert.equal(percentileRank(3, [1, 2, 3, 4]), 63)
  assert.equal(percentileRank(0, [1, 2]), 0)
  assert.equal(percentileRank(9, [1, 2]), 100)
  assert.equal(percentileRank(1, []), null)
})

test('withDerivedRates adds engagement and follow rates only when views are positive', () => {
  const rates = withDerivedRates({ views: 200, likes: 10, comments: 2, favorites: 6, shares: 2, followersGained: 3 })
  assert.equal(rates.engagementRate, 10)
  assert.equal(rates.followRate, 15)
  assert.equal(withDerivedRates({ views: 0, likes: 1, comments: 0, favorites: 0, shares: 0 }).engagementRate, undefined)
  assert.equal(withDerivedRates({ views: 100, likes: 1 }).engagementRate, undefined)
})

test('compareToPeers skips metrics with too few peer values and handles zero medians', () => {
  const result = compareToPeers({ views: 50, shares: 1 }, [{ views: 10, shares: 0 }, { views: 20, shares: 0 }, { views: 30, shares: 0 }])
  assert.deepEqual(result.views, { value: 50, median: 20, p25: 15, p75: 25, percentile: 100, ratioToMedian: 2.5 })
  assert.equal(result.shares?.ratioToMedian, null)
  assert.deepEqual(compareToPeers({ views: 1 }, [{ views: 1 }, { views: 2 }]), {})
})

test('ageInDays floors and never goes negative', () => {
  assert.equal(ageInDays(new Date(now.getTime() - 2.9 * day).toISOString(), now), 2)
  assert.equal(ageInDays(new Date(now.getTime() + day).toISOString(), now), 0)
})

test('median baseline is not dragged up by a single viral note', () => {
  const items = [note('t', 100), note('a', 90), note('b', 110), note('c', 100), note('viral', 100000)]
  const benchmark = buildContentBenchmark(items[0], items, { now })
  assert.equal(benchmark.metrics.views?.median, 105)
  assert.equal(benchmark.peerCount, 4)
})

test('prefers same content type peers and falls back to all types with a caveat', () => {
  const items = [note('t', 100), note('a', 100), note('b', 100), note('c', 100), note('img', 9999, { contentType: '图文' })]
  const sameType = buildContentBenchmark(items[0], items, { now })
  assert.equal(sameType.peerScope, 'same-type')
  assert.equal(sameType.peerCount, 3)

  const mixed = buildContentBenchmark(items[4], items, { now })
  assert.equal(mixed.peerScope, 'all')
  assert.match(mixed.caveats.join(), /混合了不同内容类型/)
})

test('aligns by the longest growth window the target and enough peers share', () => {
  const items = [note('t', 1), note('a', 1), note('b', 1), note('c', 1)]
  const growthData = [growth('t', 14, 500, true), growth('a', 14, 100), growth('b', 14, 200), growth('c', 14, 300)]
  const benchmark = buildContentBenchmark(items[0], items, { now, growth: growthData })
  assert.equal(benchmark.basis, 'age-aligned')
  assert.equal(benchmark.windowDays, 14)
  assert.equal(benchmark.metrics.views?.median, 200)
  assert.equal(benchmark.metrics.averageWatchSeconds, undefined)
  assert.match(benchmark.caveats.join(), /插值/)
})

test('falls back to cumulative comparison with caveats for young notes and tiny groups', () => {
  const young = note('t', 10, { publishedAt: new Date(now.getTime() - 2 * day).toISOString() })
  const items = [young, note('a', 100), note('b', 100), note('c', 100)]
  const benchmark = buildContentBenchmark(young, items, { now, growth: [growth('t', 7, null)] })
  assert.equal(benchmark.basis, 'cumulative')
  assert.equal(benchmark.ageDays, 2)
  assert.match(benchmark.caveats.join(), /累计值/)
  assert.match(benchmark.caveats.join(), /发布仅 2 天/)

  const tiny = buildContentBenchmark(young, [young, note('a', 1)], { now })
  assert.deepEqual(tiny.metrics, {})
  assert.match(tiny.caveats.join(), /不足 3 篇/)
})

test('formatBenchmarkForPrompt renders precomputed numbers, cumulative warnings and caveats', () => {
  const items = [note('t', 300), note('a', 100), note('b', 200), note('c', 250)]
  const text = formatBenchmarkForPrompt(buildContentBenchmark(items[0], items, { now }))
  assert.match(text, /观看：本篇 300，中位数 200（P25 150 \/ P75 225），高于 100% 的对比笔记，为中位数的 1.50 倍（累计值，受发布天数影响）/)
  assert.match(text, /注意：/)
  assert.match(formatBenchmarkForPrompt(buildContentBenchmark(items[0], [items[0]], { now })), /无可用的账号内对比数据/)
})

test('buildAccountBenchmark groups by type and tags and ranks each note within its type', () => {
  const items = [
    note('a', 100, { tags: ['教程'] }), note('b', 200, { tags: ['教程'] }), note('c', 300), note('d', 400, { tags: ['测评'] }),
    note('img', 50, { contentType: '图文' }),
  ]
  const benchmark = buildAccountBenchmark(items, now)
  assert.deepEqual(benchmark.byContentType.map((group) => [group.name, group.count, group.medianViews]), [['视频', 4, 250], ['图文', 1, 50]])
  assert.deepEqual(benchmark.byTag.map((group) => group.name), ['教程'])
  assert.equal(benchmark.items.find((item) => item.id === 'd')?.viewsPercentile, 100)
  assert.equal(benchmark.items.find((item) => item.id === 'img')?.viewsPercentile, null)
  assert.equal(benchmark.items[0].ageDays, 30)
})

test('formatAccountBenchmarkForPrompt lists group medians and one compact line per note', () => {
  const items = [note('a', 100, { tags: ['教程'] }), note('b', 200, { tags: ['教程'] }), note('c', 300), note('d', 400)]
  const text = formatAccountBenchmarkForPrompt(items, buildAccountBenchmark(items, now))
  assert.match(text, /- 视频（4 篇）：观看中位数 250/)
  assert.match(text, /- 教程（2 篇）/)
  assert.match(text, /\[d\] 笔记d \| 视频 \| 发布 30 天 \| 曝光 4000 \| 观看 400（同类 P100）/)
  assert.equal(text.split('\n').filter((line) => line.startsWith('- [')).length, 4)
})
