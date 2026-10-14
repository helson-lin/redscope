import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StudioWorkspace } from './studio-workspace.tsx'
import StudioPage from '../../app/(dashboard)/studio/page.tsx'

const draft = { source: { kind: 'x', title: '', ownWork: false, id: '123', url: 'https://x.com/example/status/123', author: 'example', text: '<script>bad</script>', images: ['https://pbs.twimg.com/media/example.jpg'], mode: 'public', warnings: ['仅分析单条'] }, imageMode: 'text-only', generatedAt: '2026-10-13T00:00:00.000Z', cards: null, cardTheme: 'paper', topicId: null, copy: { summary: '摘要', imageAnalysis: [], title: '草稿标题', body: '草稿正文', tags: ['分享'], cards: [{ heading: '封面', body: '内容' }, { heading: '要点一', body: '内容一' }, { heading: '要点二', body: '内容二' }] } }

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

test('non-X drafts link to their source, hide photo controls and explain missing images', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, source: { ...draft.source, kind: 'github', url: 'https://github.com/a/b', id: 'a-b', title: 'a/b', author: 'a', images: [] } } }))
  assert.match(html, /查看来源/); assert.doesNotMatch(html, /查看原推文/)
  assert.match(html, /原始素材 · GitHub · a\/b/)
  assert.match(html, /这类素材不带配图/); assert.doesNotMatch(html, /本次未分析原图|添加原作者水印/)
  assert.match(html, /aria-checked="true"[^>]*>GitHub</)
  assert.match(html, /GitHub 链接/)
})

test('own-work drafts start with the own-work box checked and the watermark off', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, source: { ...draft.source, ownWork: true } } }))
  assert.match(html, /<input type="checkbox"[^>]*checked=""[^>]*\/><span>这是我自己的作品/)
  assert.doesNotMatch(html, /checked=""[^>]*\/>添加原作者水印/)
  assert.doesNotMatch(html, /来源 X · @example/)
})

test('drafts without cards offer to generate a cover and cards', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: draft }))
  assert.match(html, /05 \/ 封面与卡片/); assert.match(html, /生成封面与卡片/)
  assert.doesNotMatch(html, /导出时包含封面与卡片/)
})

test('drafts with cards show editable text, templates, export toggle and blocking problems', () => {
  const cards = { cover: { title: '封面标题', subtitle: '副标题' }, cards: [{ heading: '第一张', points: ['要点甲', '要点乙'] }, { heading: '第二张', points: ['要点丙'] }] }
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, cards, cardTheme: 'mint' } }))
  assert.match(html, /value="封面标题"/); assert.match(html, /value="第一张"/); assert.match(html, /要点甲\n要点乙/)
  assert.match(html, /aria-checked="true"[^>]*>.*?薄荷/s); assert.match(html, /导出时包含封面与卡片/); assert.match(html, /按当前正文重新生成/)
  assert.doesNotMatch(html, /删除卡片 1/)
  const invalid = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, cards: { ...cards, cover: { title: '题'.repeat(25), subtitle: '' } } } }))
  assert.match(invalid, /封面标题超过 24 字符/)
  assert.match(invalid, /disabled=""[^>]*>.*?导出发布包 ZIP/s)
})

test('export footer explains that exported drafts are tracked after publishing', () => {
  assert.match(renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: draft })), /导出或复制文案时会记录到「发布追踪」/)
})

test('topic drafts select the topic kind with a brief instead of a link field', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, source: { ...draft.source, kind: 'topic', url: '', id: 'topic-1', title: '选题', author: '选题库', images: [] } } }))
  assert.match(html, /aria-checked="true"[^>]*>选题</)
  assert.match(html, /选题说明/); assert.match(html, /【待补充】/)
  assert.doesNotMatch(html, /X 推文链接|来源链接/)
})

test('studio header offers the draft box and a new blank draft instead of clearing', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: draft }))
  assert.match(html, />草稿箱</); assert.match(html, />新建草稿</)
  assert.doesNotMatch(html, /清除草稿/)
  assert.doesNotMatch(html, /role="dialog"/)
})

test('route passes a single draft id to the workspace', async () => {
  assert.equal((await StudioPage({ searchParams: Promise.resolve({ draft: 'd1' }) })).props.draftId, 'd1')
  assert.equal((await StudioPage({ searchParams: Promise.resolve({ draft: ['a', 'b'] }) })).props.draftId, null)
})

test('draft box dialog renders a loading state only while open', async () => {
  const { DraftBoxDialog } = await import('./draft-box-dialog.tsx')
  const props = { currentId: null, onClose() {}, onOpen() {}, onDeleted() {} }
  assert.equal(renderToStaticMarkup(createElement(DraftBoxDialog, { ...props, open: false })), '')
  const html = renderToStaticMarkup(createElement(DraftBoxDialog, { ...props, open: true }))
  assert.match(html, /role="dialog"/); assert.match(html, /草稿箱/); assert.match(html, /正在读取草稿箱/)
})

test('generation hint explains that regenerating keeps the current draft in the draft box', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: draft }))
  assert.match(html, /重新生成会得到一篇新草稿，当前草稿仍保留在草稿箱/)
  assert.doesNotMatch(html, /草稿保存在此浏览器|重新生成会替换当前草稿/)
})

test('card editors offer source images and screenshot uploads, and show chosen images', async () => {
  const cards = { cover: { title: '封面', subtitle: '', image: { kind: 'asset', id: '00000000-0000-4000-8000-000000000001' } }, cards: [{ heading: '一', points: ['要点'], image: null }, { heading: '二', points: ['要点'], image: null }] }
  const github = 'https://raw.githubusercontent.com/o/r/main/shot.png'
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, source: { ...draft.source, cardImages: [github] }, cards } }))
  assert.match(html, /src="\/api\/studio\/assets\/00000000-0000-4000-8000-000000000001"/)
  assert.match(html, /移除配图/)
  assert.ok(html.includes(`/api/studio/image?url=${encodeURIComponent(github)}`.replaceAll('&', '&amp;')))
  assert.ok(html.includes(`/api/studio/image?url=${encodeURIComponent('https://pbs.twimg.com/media/example.jpg')}`))
  assert.equal((html.match(/上传截图/g) ?? []).length >= 2, true)
})

test('drafts with fact checks show a non-blocking review list', () => {
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, copy: { ...draft.copy, factChecks: ['某组件库支持流式渲染'] } } }))
  assert.match(html, /发布前请核对/); assert.match(html, /某组件库支持流式渲染/)
  assert.doesNotMatch(renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: draft })), /发布前请核对/)
})

test('researched topic drafts list their references as links', () => {
  const references = [{ title: 'Rare UI 文档', url: 'https://rareui.dev/docs' }]
  const html = renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: { ...draft, source: { ...draft.source, references } } }))
  assert.match(html, /参考资料（1 篇，按选题自动检索）/)
  assert.match(html, /href="https:\/\/rareui\.dev\/docs"[^>]*rel="noreferrer"[^>]*>Rare UI 文档</)
  assert.doesNotMatch(renderToStaticMarkup(createElement(StudioWorkspace, { initialDraft: draft })), /按选题自动检索/)
})
