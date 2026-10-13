import assert from 'node:assert/strict'
import { test } from 'node:test'
import { studioDraftSchema, studioPublicationCopySchema } from '@redscope/contracts'
import { parseGeneratedStudioCopy } from './studio-copy.ts'

const copy = { summary: '设计分析', imageStatus: 'analyzed', imageAnalysis: ['第一张的布局', '第二张的字体', '第三张的配色', '第四张的层级'], title: '设计图片的细节', body: '正文', tags: ['UI设计'], cards: [{ heading: '封面', body: '说明' }, { heading: '布局', body: '说明' }, { heading: '配色', body: '说明' }] }

test('preserves valid four-photo copy and enforces actual image grouping', () => {
  assert.deepEqual(parseGeneratedStudioCopy(copy, 4).imageAnalysis, copy.imageAnalysis)
  assert.throws(() => parseGeneratedStudioCopy(copy, 3), /需要 3 张.*实际返回 4 项/)
  assert.throws(() => parseGeneratedStudioCopy({ ...copy, imageStatus: 'unreadable' }, 4), /无法读取或辨认/)
  assert.throws(() => parseGeneratedStudioCopy({ ...copy, imageStatus: undefined }, 4), /未确认读取/)
})

test('normalizes topic hashes, duplicate topics, paragraphs without requiring generated cards without losing text', () => {
  const value = { ...copy, summary: ['要点一', '要点二'], body: ['第一段', '第二段'], tags: [' #UI设计 ', '＃UI设计', '设计灵感'], cards: copy.cards.map((card) => ({ title: card.heading, content: ['说明一', '说明二'] })), imageAnalysis: copy.imageAnalysis.map((analysis) => ({ description: analysis })) }
  const parsed = parseGeneratedStudioCopy(value, 4)
  assert.deepEqual(parsed.tags, ['UI设计', '设计灵感']); assert.equal(parsed.body, '第一段\n第二段'); assert.equal(parsed.summary, '要点一\n要点二')
  assert.equal('cards' in parsed, false); assert.deepEqual(parsed.imageAnalysis, copy.imageAnalysis)
})

test('keeps complete analysis and overlong draft fields while publication still rejects excess', () => {
  const value = { ...copy, summary: '字'.repeat(1200), imageAnalysis: ['分析'.repeat(600)], title: '标题'.repeat(12), body: '正文'.repeat(450), cards: copy.cards.map((card) => ({ ...card, body: '说明'.repeat(90) })) }
  const parsed = parseGeneratedStudioCopy(value, 1)
  assert.equal(parsed.title, value.title); assert.equal(parsed.body, value.body); assert.equal(parsed.imageAnalysis[0], value.imageAnalysis[0])
  assert.equal(studioPublicationCopySchema.safeParse(parsed).success, false)
  assert.equal(studioDraftSchema.safeParse({ source: { id: '1', url: 'https://x.com/design/status/1', author: 'design', text: '', images: ['https://pbs.twimg.com/media/design.jpg'], mode: 'public', warnings: [] }, copy: parsed, imageMode: 'vision', generatedAt: '2026-10-13T00:00:00.000Z' }).success, true)
})

test('single-photo observations are merged and text-only output cannot claim picture observations', () => {
  assert.equal(parseGeneratedStudioCopy(copy, 1).imageAnalysis[0], copy.imageAnalysis.join('\n'))
  assert.deepEqual(parseGeneratedStudioCopy(copy, 0).imageAnalysis, [])
})

test('rejects malformed output with exact field names and bounds safety sizes', () => {
  for (const value of [null, false, 'bad', []]) assert.throws(() => parseGeneratedStudioCopy(value, 0), /JSON 对象/)
  assert.throws(() => parseGeneratedStudioCopy({ ...copy, title: null }, 0), /标题.*类型/)
  assert.throws(() => parseGeneratedStudioCopy({ ...copy, title: '字'.repeat(201) }, 0), /标题.*安全长度/)
  assert.throws(() => parseGeneratedStudioCopy({ ...copy, body: '字'.repeat(8001) }, 0), /正文.*安全长度/)
  assert.throws(() => parseGeneratedStudioCopy({ ...copy, tags: [123] }, 0), /话题.*类型/)
  for (const count of [-1, 5, 1.5, NaN]) assert.throws(() => parseGeneratedStudioCopy(copy, count), /原图数量/)
})
