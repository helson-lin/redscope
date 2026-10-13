import assert from 'node:assert/strict'
import test from 'node:test'
import type { XhsImportResult } from '@redscope/contracts'
import { mergeAccountImports } from './account-imports.ts'

function report(name: string, time: string, metrics: XhsImportResult['metrics'], trends: XhsImportResult['trends'] = {}): XhsImportResult {
  return { id: time, fileName: name, fileSize: 1, importedAt: time, source: 'xiaohongshu-30-day',
    sheets: [{ name, headers: ['指标', '数值'], rows: [], recognizedAs: '账号指标总览', validRows: 0, issueRows: 0 }],
    metrics, trends, totalRows: 0, dateRange: { start: '2026-09-13', end: '2026-10-12' }, warnings: [], contentItems: [] }
}

test('merges publishing, interactions and followers for the same period without mutating inputs', () => {
  const inputs = [report('账号总体发布数据', '2026-10-13T01:00:00Z', { totalPosts: 13 }),
    report('账号总体互动数据', '2026-10-13T02:00:00Z', { likes: 73 }, { likes: [{ date: '2026-10-12', value: 11, rawValue: 11 }] }),
    report('账号总体涨粉数据', '2026-10-13T03:00:00Z', { netFollowers: 9 })]
  const before = structuredClone(inputs)
  const result = mergeAccountImports(inputs)!
  assert.deepEqual(result.metrics, { netFollowers: 9, likes: 73, totalPosts: 13 })
  assert.equal(result.trends.likes?.[0].value, 11)
  assert.deepEqual(inputs, before)
})

test('ignores older periods and replaces the entire prior category', () => {
  const old = report('账号总体互动数据', '2026-10-13T01:00:00Z', { likes: 99, comments: 5 })
  const latest = report('账号总体互动数据', '2026-10-13T02:00:00Z', { likes: 0 })
  const otherPeriod = report('账号总体观看数据', '2026-10-12T01:00:00Z', { views: 100 })
  otherPeriod.dateRange!.end = '2026-10-11'
  assert.deepEqual(mergeAccountImports([old, latest, otherPeriod])?.metrics, { likes: 0 })
  assert.equal(mergeAccountImports([]), null)
  assert.equal(mergeAccountImports([{ ...old, source: 'generic-spreadsheet' }]), null)
})
