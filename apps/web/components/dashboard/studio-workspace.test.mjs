import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StudioWorkspace } from './studio-workspace.tsx'
import StudioPage from '../../app/(dashboard)/studio/page.tsx'

const draft = { source: { id: '123', url: 'https://x.com/example/status/123', author: 'example', text: '<script>bad</script>', images: ['https://pbs.twimg.com/media/example.jpg'], mode: 'public', warnings: ['仅分析单条'] }, imageMode: 'text-only', generatedAt: '2026-10-13T00:00:00.000Z', copy: { summary: '摘要', imageAnalysis: [], title: '草稿标题', body: '草稿正文', tags: ['分享'], cards: [{ heading: '封面', body: '内容' }, { heading: '要点一', body: '内容一' }, { heading: '要点二', body: '内容二' }] } }

test('route renders safe empty workspace with required link and disabled generation', async () => {
  const html = renderToStaticMarkup(await StudioPage({ searchParams: Promise.resolve({}) }))
  assert.match(html, /X 推文链接/); assert.match(html, /type="url"/); assert.match(html, /生成小红书草稿/); assert.match(html, /disabled=""/)
  assert.doesNotMatch(html, /导出发布包 ZIP/)
})

test('draft renders editable copy, original reference images and original-author watermark', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: draft }))
  assert.match(html, /草稿标题/); assert.match(html, /草稿正文/); assert.match(html, /发布参考图/); assert.match(html, /来源 X · @example/); assert.doesNotMatch(html, /图文卡片|卡片 3 标题/); assert.match(html, /导出发布包 ZIP/)
  assert.match(html, /本次未分析原图/); assert.match(html, /当前未接入自动发布/)
  assert.doesNotMatch(html, /<script>bad/); assert.match(html, /&lt;script&gt;bad/)
})

test('vision draft displays actual photo observations', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, imageMode: 'vision', copy: { ...draft.copy, imageAnalysis: ['图表趋势向上'] } } }))
  assert.match(html, /图表趋势向上/); assert.doesNotMatch(html, /本次未分析原图/)
})

test('photo-only draft renders photos, observations and absence of caption', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, source: { ...draft.source, text: '' }, imageMode: 'vision', copy: { ...draft.copy, title: '设计图片的布局分析', imageAnalysis: ['图片展示了清晰的字体层级'] } } }))
  assert.match(html, /设计图片的布局分析/); assert.match(html, /图片展示了清晰的字体层级/)
  assert.match(html, /纯图片推文，无文字正文/); assert.match(html, /纯图片推文可以只补充原图/)
  assert.doesNotMatch(html, /默认仅分析文字|手动补图需同时提供原文/)
})

test('overlong generated text remains editable with specific publication warnings', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, copy: { ...draft.copy, title: '题'.repeat(21), body: '文'.repeat(801) } } }))
  assert.match(html, /草稿已保留完整内容/); assert.match(html, /标题超过 20 字符（当前 21）/); assert.match(html, /正文超过 800 字符/)
  assert.ok(html.includes('题'.repeat(21))); assert.ok(html.includes('文'.repeat(801)))
  assert.match(html, /disabled=""[^>]*>.*?导出发布包 ZIP/s)
})

test('route passes a single topic id to the workspace and ignores repeated params', async () => {
  assert.equal((await StudioPage({ searchParams: Promise.resolve({ topic: 'abc' }) })).props.topicId, 'abc')
  assert.equal((await StudioPage({ searchParams: Promise.resolve({ topic: ['a', 'b'] }) })).props.topicId, null)
})
