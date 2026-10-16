import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

globalThis.__feedsTestApi = new Proxy({}, { get: () => () => new Promise(() => {}) })
globalThis.__feedsTestDashboard = () => ({ showToast() {} })
globalThis.__feedsTestLink = ({ href, children, ...props }) => createElement('a', { ...props, href }, children)
const api = ['collectFeedSource', 'createFeedSource', 'deleteFeedSource', 'fetchFeedItems', 'fetchFeedSources', 'fetchFeedStatus', 'promoteFeedItem', 'startFeedJob', 'updateFeedItem', 'updateFeedSource']
  .map((name) => `export const ${name}=(...a)=>globalThis.__feedsTestApi.${name}(...a);`).join('')
registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@/lib/import-api') return { url: `data:text/javascript,${encodeURIComponent(api)}`, shortCircuit: true }
  if (specifier === '@/lib/dashboard/dashboard-context') return { url: 'data:text/javascript,export const useDashboard=globalThis.__feedsTestDashboard', shortCircuit: true }
  if (specifier === 'next/link') return { url: 'data:text/javascript,export default globalThis.__feedsTestLink', shortCircuit: true }
  if (specifier.startsWith('@/')) {
    for (const ext of ['.ts', '.tsx']) {
      const url = new URL('../../' + specifier.slice(2) + ext, import.meta.url)
      if (existsSync(url)) return next(url.href, context)
    }
  }
  return next(specifier, context)
} })
const { FeedBoard, FeedItemCard, SourcePanel } = await import('./feed-board.tsx')

const noop = () => {}
const source = { id: '00000000-0000-4000-8000-0000000000a1', kind: 'reddit', target: 'LocalLLaMA', name: 'r/LocalLLaMA', weight: 4, enabled: true, lastFetchedAt: null, lastError: null, lastNewCount: 0, createdAt: '2026-10-14T00:00:00.000Z' }
const item = { id: '00000000-0000-4000-8000-0000000000b1', sourceId: source.id, sourceName: 'r/LocalLLaMA', sourceKind: 'reddit', title: 'New local model', url: 'https://www.reddit.com/r/LocalLLaMA/comments/1/', author: 'alice', excerpt: 'raw text', summary: null, tags: ['开源模型'], relevance: null, relevanceReason: null, status: 'new', topicId: null, publishedAt: '2026-10-14T00:00:00.000Z', fetchedAt: '2026-10-14T00:00:00.000Z' }

test('feed board shows a loading placeholder before data arrives', () => {
  assert.match(renderToStaticMarkup(createElement(FeedBoard)), /正在加载选题池/)
})

test('source panel starts collapsed when sources exist and expanded when empty', () => {
  const collapsed = renderToStaticMarkup(createElement(SourcePanel, { sources: [source, { ...source, id: 'x', lastError: '失败' }], onAdded: noop, onPatch: noop, onRemove: noop, onError: noop, onCollect: noop, busy: false, collectingId: null }))
  assert.match(collapsed, /aria-expanded="false"/)
  assert.match(collapsed, /2 个 · 1 个采集失败/)
  assert.doesNotMatch(collapsed, /添加信息源/)
  const empty = renderToStaticMarkup(createElement(SourcePanel, { sources: [], onAdded: noop, onPatch: noop, onRemove: noop, onError: noop, onCollect: noop, busy: false, collectingId: null }))
  assert.match(empty, /aria-expanded="true"/)
  assert.match(empty, /还没有信息源，展开添加/)
  assert.match(empty, /添加信息源/)
  assert.doesNotMatch(empty, /<ul/)
})

test('expanded source panel lists sources with weight, fetch result and the add form guide', () => {
  const html = renderToStaticMarkup(createElement(SourcePanel, { sources: [source, { ...source, id: 'x', name: 'Broken', lastError: '不是 RSS 或 Atom 订阅' }], onAdded: noop, onPatch: noop, onRemove: noop, onError: noop, onCollect: noop, busy: false, collectingId: 'x', defaultOpen: true }))
  assert.match(html, /aria-label="立即采集信息源「r\/LocalLLaMA」"/)
  assert.match(html, /采集中/)
  assert.match(html, /aria-expanded="true"/)
  assert.match(html, /Reddit<\/span>r\/LocalLLaMA/)
  assert.match(html, /还没有采集过/)
  assert.match(html, /上次采集失败：不是 RSS 或 Atom 订阅/)
  assert.match(html, /<option value="4" selected="">权重 4<\/option>/)
  for (const label of ['Hacker News', 'GitHub 新项目', 'GitHub Trending', 'YouTube', 'RSS', '最低分数', '添加信息源', 'Hacker News 100+']) assert.ok(html.includes(label), label)
})

test('feed item card links the original and offers actions by status', () => {
  const fresh = renderToStaticMarkup(createElement(FeedItemCard, { item, onPromote: noop, onStatus: noop }))
  assert.match(fresh, /href="https:\/\/www\.reddit\.com\/r\/LocalLLaMA\/comments\/1\/" target="_blank" rel="noopener noreferrer"/)
  assert.match(fresh, /r\/LocalLLaMA · alice/)
  assert.match(fresh, /原文摘录/)
  assert.match(fresh, /raw text/)
  assert.match(fresh, /style="background-color:color-mix\(in oklab, #[0-9a-f]{6} 14%, var\(--card\)\)[^"]*"[^>]*>开源模型/)
  assert.ok(fresh.includes('加入选题库') && fresh.includes('忽略'))

  const summarized = renderToStaticMarkup(createElement(FeedItemCard, { item: { ...item, summary: '中文摘要' }, onPromote: noop, onStatus: noop }))
  assert.match(summarized, /中文摘要/)
  assert.doesNotMatch(summarized, /原文摘录/)

  const ignored = renderToStaticMarkup(createElement(FeedItemCard, { item: { ...item, status: 'ignored' }, onPromote: noop, onStatus: noop }))
  assert.ok(ignored.includes('恢复') && !ignored.includes('加入选题库'))
  const picked = renderToStaticMarkup(createElement(FeedItemCard, { item: { ...item, status: 'picked' }, onPromote: noop, onStatus: noop }))
  assert.match(picked, /href="\/topics"[^>]*>.*已在选题库/)
})

const { KanbanBoard } = await import('./kanban-board.tsx')

test('kanban board renders each column with counts, empty hints and draggable cards', () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, {
    ariaLabel: '测试看板',
    columns: [{ key: 'a', label: '列 A' }, { key: 'b', label: '列 B', empty: '这里是空的' }],
    items: [{ id: '1', col: 'a', name: '卡片一' }, { id: '2', col: 'a', name: '卡片二' }],
    columnOf: (entry) => entry.col,
    getId: (entry) => entry.id,
    renderCard: (entry) => createElement('span', null, entry.name),
    onMove: noop,
  }))
  assert.match(html, /role="list" aria-label="测试看板"/)
  assert.match(html, /aria-label="列 A（2）"/)
  assert.match(html, /aria-label="列 B（0）"/)
  assert.equal(html.match(/draggable="true"/g).length, 2)
  assert.ok(html.indexOf('卡片一') < html.indexOf('卡片二'))
  assert.match(html, /这里是空的/)
})


test('feed item card shows relevance with its reason and explains auto-ignored items', () => {
  const scored = renderToStaticMarkup(createElement(FeedItemCard, { item: { ...item, relevance: 8, relevanceReason: '贴合 AI 工具定位' }, onPromote: noop, onStatus: noop }))
  assert.match(scored, /相关度 8/)
  assert.match(scored, /status-good-tint/)
  assert.match(scored, /贴合 AI 工具定位/)
  const ignored = renderToStaticMarkup(createElement(FeedItemCard, { item: { ...item, status: 'ignored', relevance: 1, relevanceReason: '与定位无关的硬件新闻' }, onPromote: noop, onStatus: noop }))
  assert.match(ignored, /已自动忽略：与定位无关的硬件新闻/)
  assert.doesNotMatch(renderToStaticMarkup(createElement(FeedItemCard, { item, onPromote: noop, onStatus: noop })), /相关度/)
})
