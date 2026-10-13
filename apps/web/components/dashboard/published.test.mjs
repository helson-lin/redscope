import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

globalThis.__publishedTestApi = { fetchTrackedDrafts: () => new Promise(() => {}), fetchLatestImport: () => new Promise(() => {}) }
globalThis.__publishedTestDashboard = () => ({ showToast() {} })
globalThis.__publishedTestLink = ({ href, children, ...props }) => createElement('a', { ...props, href }, children)
const api = ['fetchLatestImport', 'fetchTrackedDrafts', 'linkTrackedDraft', 'matchTrackedDrafts', 'rejectTrackedDraft', 'unlinkTrackedDraft']
  .map((name) => `export const ${name}=(...a)=>globalThis.__publishedTestApi.${name}(...a);`).join('')
registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@/lib/import-api') return { url: `data:text/javascript,${encodeURIComponent(api)}`, shortCircuit: true }
  if (specifier === '@/lib/dashboard/dashboard-context') return { url: 'data:text/javascript,export const useDashboard=globalThis.__publishedTestDashboard', shortCircuit: true }
  if (specifier === 'next/link') return { url: 'data:text/javascript,export default globalThis.__publishedTestLink', shortCircuit: true }
  if (specifier.startsWith('@/')) {
    for (const ext of ['.ts', '.tsx']) {
      const url = new URL('../../' + specifier.slice(2) + ext, import.meta.url)
      if (existsSync(url)) return next(url.href, context)
    }
  }
  return next(specifier, context)
} })
const { PublishedTracker } = await import('./published-tracker.tsx')
const { navigation } = await import('../../lib/dashboard/navigation.ts')

test('published tracker shows a loading placeholder before data arrives', () => {
  assert.match(renderToStaticMarkup(createElement(PublishedTracker)), /正在加载发布追踪/)
})

test('navigation links to the published tracker after the studio', () => {
  const labels = navigation[0].items.map((item) => item.label)
  assert.equal(labels[labels.indexOf('内容工坊') + 1], '发布追踪')
  assert.ok(navigation[0].items.some((item) => item.href === '/published'))
})
