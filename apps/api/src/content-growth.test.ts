import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildContentItemGrowth, milestoneAt, type GrowthSnapshot } from './content-growth.ts'

const day = 24 * 60 * 60 * 1000
const publishedAt = new Date('2026-08-01T12:00:00Z')

function snapshot(daysAfter: number, views: number): GrowthSnapshot {
  return {
    importedAt: new Date(publishedAt.getTime() + daysAfter * day),
    impressions: views * 10, views, coverClickRate: 10, likes: views / 10, comments: 0, favorites: views / 20, shares: 0, followersGained: views / 100,
  }
}

test('picks the snapshot closest to the boundary within tolerance', () => {
  const result = milestoneAt([snapshot(6.9, 700), snapshot(7.1, 720)], publishedAt.getTime() + 7 * day, Date.now())
  assert.deepEqual(result.status === 'ok' && [result.estimated, result.values.views], [false, 700])
})

test('interpolates between bracketing snapshots', () => {
  const result = milestoneAt([snapshot(6, 600), snapshot(8, 800)], publishedAt.getTime() + 7 * day, Date.now())
  assert.deepEqual(result.status === 'ok' && [result.estimated, result.values.views], [true, 700])
})

test('refuses to estimate across a gap wider than three days', () => {
  assert.equal(milestoneAt([snapshot(2, 200), snapshot(12, 1200)], publishedAt.getTime() + 7 * day, Date.now()).status, 'missing')
})

test('marks windows the note has not reached yet as pending', () => {
  const growth = buildContentItemGrowth('a', publishedAt, [snapshot(7, 700), snapshot(10, 900)], new Date(publishedAt.getTime() + 10 * day))
  assert.equal(growth.milestones[7].status, 'ok')
  assert.equal(growth.milestones[14].status, 'pending')
  assert.equal(growth.milestones[30].status, 'pending')
})
