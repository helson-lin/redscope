import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
let authStatus = 'authenticated'
globalThis.__accountDashboardAuth = () => ({ status: authStatus })
globalThis.__accountTestLink = ({ href, children, ...props }) => createElement('a', { ...props, href }, children)
registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@/lib/auth') return { url: 'data:text/javascript,export const useAuth=globalThis.__accountDashboardAuth', shortCircuit: true }
  if (specifier === 'next/navigation') return { url: 'data:text/javascript,export const useRouter=()=>({push(){},replace(){}});export const usePathname=()=>"/overview";', shortCircuit: true }
  if (specifier === 'next/link') return { url: 'data:text/javascript,export default globalThis.__accountTestLink', shortCircuit: true }
  if (specifier.startsWith('@/')) {
    for (const ext of ['.ts', '.tsx']) {
      const url = new URL('../../' + specifier.slice(2) + ext, import.meta.url)
      if (existsSync(url)) return next(url.href, context)
    }
  }
  return next(specifier, context)
} })
const { Overview } = await import('./overview.tsx')
const { TrendAnalysis } = await import('./trend-analysis.tsx')
const { default: DashboardLayout } = await import('../../app/(dashboard)/layout.tsx')
const data = { id: 'account', fileName: 'account.xlsx', fileSize: 1, importedAt: '2026-10-13T00:00:00Z', source: 'xiaohongshu-30-day', sheets: [], metrics: { totalPosts: 13, videoPosts: 3, imagePosts: 10, likes: 73, netFollowers: 9 }, trends: { totalPosts: [{ date: '2026-10-12', value: 13, rawValue: 13 }], likes: [{ date: '2026-10-12', value: 73, rawValue: 73 }], netFollowers: [{ date: '2026-10-12', value: 9, rawValue: 9 }] }, totalRows: 1, dateRange: { start: '2026-10-12', end: '2026-10-12' }, warnings: [], contentItems: [] }
test('overview and trends display imported account categories instead of the empty state', () => {
  for (const Component of [Overview, TrendAnalysis]) {
    const html = renderToStaticMarkup(createElement(Component, { data, onImport() {} }))
    assert.doesNotMatch(html, /还没有可分析的数据/)
    for (const label of ['总发布', '点赞数', '净涨粉']) assert.ok(html.includes(label))
    assert.match(html, /73/)
  }
})
test('overview retains the empty state without account data and accepts zero counters', () => {
  assert.match(renderToStaticMarkup(createElement(Overview, { data: null, onImport() {} })), /还没有可分析的数据/)
  const html = renderToStaticMarkup(createElement(Overview, { data: { ...data, metrics: { totalPosts: 0 }, trends: {} }, onImport() {} }))
  assert.match(html, /总发布/)
  assert.doesNotMatch(html, /还没有可分析的数据/)
})
test('dashboard layout renders authenticated content and shields it during session checks', () => {
  const child = createElement('p', null, 'account-content')
  authStatus = 'authenticated'
  assert.match(renderToStaticMarkup(createElement(DashboardLayout, null, child)), /account-content/)
  authStatus = 'loading'
  const html = renderToStaticMarkup(createElement(DashboardLayout, null, child))
  assert.doesNotMatch(html, /account-content/)
  assert.match(html, /正在进入工作台/)
})


test('source labels cover account variants and the other import categories', async () => {
  const { sourceLabel } = await import('../../lib/dashboard/format.ts')
  assert.equal(sourceLabel('xiaohongshu-30-day'), '小红书近 30 日账号数据')
  assert.equal(sourceLabel('xiaohongshu-note-list'), '小红书笔记列表明细')
  assert.equal(sourceLabel('xiaohongshu-note-detail'), '小红书单篇数据明细')
  assert.equal(sourceLabel('generic-spreadsheet'), '通用表格')
})
