import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchDraftsToNotes, normalizeTitle, publishToleranceMs, similarThreshold, titleSimilarity } from './draft-matching.ts'

const exportedAt = '2026-10-10T00:00:00.000Z'
const later = '2026-10-11T00:00:00.000Z'

test('normalizeTitle drops whitespace, punctuation, symbols and emoji and lowercases', () => {
  assert.equal(normalizeTitle(' FanBar：Mac 风扇控制！🔥 '), 'fanbarmac风扇控制')
  assert.equal(normalizeTitle('🔥！'), '')
})

test('titleSimilarity is 1 for normalized matches, high for small edits and 0 for empty titles', () => {
  assert.equal(titleSimilarity('Mac 风扇控制工具', 'mac风扇控制工具!'), 1)
  assert.ok(titleSimilarity('菜单栏管 Mac 风扇', '用菜单栏管 Mac 风扇') >= similarThreshold)
  assert.ok(titleSimilarity('菜单栏管 Mac 风扇', '今天吃什么') < 0.2)
  assert.equal(titleSimilarity('🔥', '风扇'), 0)
  assert.equal(titleSimilarity('风', '风扇'), 0)
})

test('matchDraftsToNotes links exact titles, suggests similar ones and ignores dissimilar or earlier notes', () => {
  const drafts = [
    { id: 'd1', title: 'FanBar 风扇控制', exportedAt },
    { id: 'd2', title: '菜单栏管 Mac 风扇', exportedAt },
    { id: 'd3', title: '完全无关的标题', exportedAt },
    { id: 'd4', title: '旧笔记的标题', exportedAt },
  ]
  const notes = [
    { id: 'n1', title: 'FanBar风扇控制', publishedAt: later },
    { id: 'n2', title: '用菜单栏管 Mac 风扇', publishedAt: later },
    { id: 'n3', title: '另一篇笔记', publishedAt: later },
    { id: 'n4', title: '旧笔记的标题', publishedAt: new Date(new Date(exportedAt).getTime() - publishToleranceMs - 1).toISOString() },
  ]
  const matches = matchDraftsToNotes(drafts, notes)
  assert.deepEqual(matches.map(({ draftId, sourceItemId, method }) => [draftId, sourceItemId, method]), [['d1', 'n1', 'exact'], ['d2', 'n2', 'similar']])
  assert.ok(matches[1].score >= similarThreshold && matches[1].score < 1)
})

test('matchDraftsToNotes is one-to-one, prefers the closest publish time and skips taken or rejected notes', () => {
  const drafts = [{ id: 'd1', title: '同一个标题', exportedAt }, { id: 'd2', title: '同一个标题', exportedAt: '2026-10-12T00:00:00.000Z' }]
  const notes = [{ id: 'n1', title: '同一个标题', publishedAt: '2026-10-12T01:00:00.000Z' }, { id: 'n2', title: '同一个标题', publishedAt: '2026-10-10T01:00:00.000Z' }]
  assert.deepEqual(matchDraftsToNotes(drafts, notes).map((m) => [m.draftId, m.sourceItemId]), [['d1', 'n2'], ['d2', 'n1']])
  assert.deepEqual(matchDraftsToNotes(drafts, notes, new Set(['n1', 'n2'])), [])
  assert.deepEqual(matchDraftsToNotes([{ ...drafts[0], rejectedItemIds: ['n1', 'n2'] }], notes), [])
  assert.deepEqual(matchDraftsToNotes([], notes), [])
})
