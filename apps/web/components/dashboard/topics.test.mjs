import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const created = []
globalThis.__topicsTestApi = {
  createTopic: async (input) => { created.push(input); if (input.pillar === '已删除') throw new Error('内容支柱不存在'); return { topic: {}, created: input.title !== '已有' } },
  fetchTopics: () => new Promise(() => {}),
  fetchAccountProfile: () => new Promise(() => {}),
}
globalThis.__topicsTestDashboard = () => ({ showToast() {} })
globalThis.__topicsTestLink = ({ href, children, ...props }) => createElement('a', { ...props, href }, children)
const api = ['createTopic', 'fetchTopics', 'fetchAccountProfile', 'updateTopic', 'deleteTopic']
  .map((name) => `export const ${name}=(...a)=>globalThis.__topicsTestApi.${name}(...a);`).join('')
registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@/lib/import-api') return { url: `data:text/javascript,${encodeURIComponent(api)}`, shortCircuit: true }
  if (specifier === '@/lib/dashboard/dashboard-context') return { url: 'data:text/javascript,export const useDashboard=globalThis.__topicsTestDashboard', shortCircuit: true }
  if (specifier === 'next/link') return { url: 'data:text/javascript,export default globalThis.__topicsTestLink', shortCircuit: true }
  if (specifier.startsWith('@/')) {
    for (const ext of ['.ts', '.tsx']) {
      const url = new URL('../../' + specifier.slice(2) + ext, import.meta.url)
      if (existsSync(url)) return next(url.href, context)
    }
  }
  return next(specifier, context)
} })
const { saveSuggestionAsTopic } = await import('./content-diagnosis-dialog.tsx')
const { TopicBoard } = await import('./topic-board.tsx')

test('saveSuggestionAsTopic records the diagnosed note as the source and trims long titles', async () => {
  assert.equal(await saveSuggestionAsTopic({ id: 'n1', title: '笔记' }, { title: '长'.repeat(120), angle: '角度', pillar: '测评' }), true)
  assert.deepEqual(created.at(-1), { title: '长'.repeat(100), angle: '角度', rationale: '', pillar: '测评', source: 'diagnosis', sourceItemId: 'n1', sourceItemTitle: '笔记' })
  assert.equal(await saveSuggestionAsTopic({ id: 'n1', title: '笔记' }, { title: '已有' }), false)
  assert.equal(created.at(-1).pillar, null)
  await assert.rejects(saveSuggestionAsTopic({ id: 'n1', title: '笔记' }, { title: 'x', pillar: '已删除' }), /内容支柱不存在/)
})

test('topic board shows a loading placeholder before topics arrive', () => {
  assert.match(renderToStaticMarkup(createElement(TopicBoard)), /正在加载选题/)
})
