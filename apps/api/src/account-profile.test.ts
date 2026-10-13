import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accountProfileUpdateSchema, type AccountProfile } from '@redscope/contracts'
import { constrainPillar, constrainTagsToPillars, formatAccountProfileForPrompt, goalFocusForPrompt, isAccountProfileEmpty } from './account-profile.ts'

const empty: AccountProfile = {
  positioning: '', audience: '', goal: null, stage: '', contentPillars: [], persona: '', avoid: '', benchmarkAccounts: '', updatedAt: null,
}

test('isAccountProfileEmpty treats null and blank profiles as empty', () => {
  assert.equal(isAccountProfileEmpty(null), true)
  assert.equal(isAccountProfileEmpty(empty), true)
  assert.equal(isAccountProfileEmpty({ ...empty, contentPillars: ['教程'] }), false)
  assert.equal(isAccountProfileEmpty({ ...empty, goal: 'brand' }), false)
})

test('formatAccountProfileForPrompt renders only filled fields and warns when empty', () => {
  const text = formatAccountProfileForPrompt({ ...empty, positioning: 'AI 工具测评', goal: 'followers', contentPillars: ['工具测评', '效率教程'] })
  assert.equal(text, '- 定位/赛道：AI 工具测评\n- 当前首要目标：涨粉\n- 内容支柱：工具测评、效率教程')
  assert.match(formatAccountProfileForPrompt(null), /尚未填写账号画像/)
  assert.match(formatAccountProfileForPrompt(empty), /不要臆测/)
})

test('goalFocusForPrompt maps every goal and is blank without one', () => {
  assert.match(goalFocusForPrompt({ ...empty, goal: 'followers' }), /千次观看涨粉/)
  assert.match(goalFocusForPrompt({ ...empty, goal: 'engagement' }), /互动率/)
  assert.match(goalFocusForPrompt({ ...empty, goal: 'conversion' }), /评论/)
  assert.match(goalFocusForPrompt({ ...empty, goal: 'brand' }), /曝光/)
  assert.equal(goalFocusForPrompt(empty), '')
  assert.equal(goalFocusForPrompt(undefined), '')
})

test('constrainTagsToPillars keeps only pillar tags and dedupes', () => {
  assert.deepEqual(constrainTagsToPillars(['教程', ' 教程 ', '测评', '杂谈'], ['教程', '测评']), ['教程', '测评'])
  assert.deepEqual(constrainTagsToPillars(['杂谈'], ['教程']), [])
  assert.deepEqual(constrainTagsToPillars(['杂谈', '', '杂谈'], []), ['杂谈'])
})

test('accountProfileUpdateSchema validates pillars and rejects unknown fields', () => {
  assert.equal(accountProfileUpdateSchema.safeParse({ contentPillars: ['教程', '教程'] }).success, false)
  assert.equal(accountProfileUpdateSchema.safeParse({ contentPillars: ['一二三四五六七八九十一二三'] }).success, false)
  assert.equal(accountProfileUpdateSchema.safeParse({ goal: 'viral' }).success, false)
  assert.equal(accountProfileUpdateSchema.safeParse({ updatedAt: null }).success, false)
  assert.deepEqual(accountProfileUpdateSchema.parse({ positioning: '  AI 工具  ', goal: null }), { positioning: 'AI 工具', goal: null })
})

test('constrainPillar keeps only known pillars', () => {
  assert.equal(constrainPillar(' 教程 ', ['教程']), '教程')
  assert.equal(constrainPillar('杂谈', ['教程']), undefined)
  assert.equal(constrainPillar(undefined, ['教程']), undefined)
  assert.equal(constrainPillar('教程', []), undefined)
})
