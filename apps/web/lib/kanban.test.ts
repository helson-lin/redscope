import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groupIntoColumns } from './kanban.ts'

test('groupIntoColumns keeps order, includes empty columns and drops unknown columns', () => {
  const items = [{ id: 1, s: 'b' }, { id: 2, s: 'a' }, { id: 3, s: 'b' }, { id: 4, s: 'x' }]
  const groups = groupIntoColumns(items, ['a', 'b', 'c'] as const, (item) => item.s as 'a' | 'b' | 'c')
  assert.deepEqual(groups.a.map((item) => item.id), [2])
  assert.deepEqual(groups.b.map((item) => item.id), [1, 3])
  assert.deepEqual(groups.c, [])
  assert.equal('x' in groups, false)
})
