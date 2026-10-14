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
const { TopicBoard, TopicCard, topicColumns, topicSourceLabel } = await import('./topic-board.tsx')
const { TopicCreateDialog } = await import('./topic-create-dialog.tsx')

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

test('topic create dialog renders the form only while open and lists content pillars', () => {
  const noop = () => {}
  assert.equal(renderToStaticMarkup(createElement(TopicCreateDialog, { open: false, pillars: [], onClose: noop, onCreated: noop })), '')
  const html = renderToStaticMarkup(createElement(TopicCreateDialog, { open: true, pillars: ['工具测评', '实操教程'], onClose: noop, onCreated: noop }))
  assert.match(html, /role="dialog"/); assert.match(html, /添加选题/)
  for (const label of ['选题标题', '内容支柱', '切入角度', '为什么值得做', '加入选题库', '取消']) assert.ok(html.includes(label), label)
  assert.match(html, /<option value="工具测评">工具测评<\/option>/)
  assert.doesNotMatch(html, /填写账号画像的内容支柱/)
  assert.match(renderToStaticMarkup(createElement(TopicCreateDialog, { open: true, pillars: [], onClose: noop, onCreated: noop })), /填写账号画像的内容支柱/)
})

test('topicSourceLabel names every topic source', () => {
  assert.equal(topicSourceLabel({ source: 'diagnosis', sourceItemTitle: '笔记 A' }), '来自《笔记 A》的 AI 诊断')
  assert.equal(topicSourceLabel({ source: 'diagnosis', sourceItemTitle: null }), '来自《笔记》的 AI 诊断')
  assert.equal(topicSourceLabel({ source: 'chat', sourceItemTitle: null }), '来自 AI 助手')
  assert.equal(topicSourceLabel({ source: 'feed', sourceItemTitle: null }), '来自选题池')
  assert.equal(topicSourceLabel({ source: 'manual', sourceItemTitle: null }), '手动添加')
})

test('topicColumns orders statuses and hides dropped unless requested', () => {
  assert.deepEqual(topicColumns(false).map((column) => column.key), ['idea', 'planned', 'drafting', 'published'])
  assert.deepEqual(topicColumns(true).map((column) => column.label), ['想法', '已排期', '创作中', '已发布', '已放弃'])
  assert.ok(topicColumns(false).every((column) => column.empty))
})

test('topic card shows score, risk note and source links for feed topics', () => {
  const topic = {
    id: '00000000-0000-4000-8000-000000000001', title: 'MCP 落地指南', angle: '选型视角', rationale: '为什么是现在：新规范', pillar: null, note: '需核实：国内可用性',
    status: 'idea', source: 'feed', sourceItemId: null, sourceItemTitle: null, score: 81, sourceLinks: [{ title: 'MCP spec', url: 'https://a.example.com/1' }],
    createdAt: '2026-10-14T00:00:00.000Z', updatedAt: '2026-10-14T00:00:00.000Z',
  }
  const noop = () => {}
  const html = renderToStaticMarkup(createElement(TopicCard, { topic, pillars: [], onStatus: noop, onPillar: noop, onDelete: noop }))
  assert.match(html, />81 分<\/span>MCP 落地指南/)
  assert.match(html, /status-good-tint/)
  assert.match(html, /满分 100，高分/)
  assert.match(html, /来自选题池/)
  assert.match(html, /需核实：国内可用性/)
  assert.match(html, /href="https:\/\/a\.example\.com\/1" target="_blank" rel="noopener noreferrer"/)
  assert.match(html, /href="\/studio\?topic=00000000-0000-4000-8000-000000000001"/)
  const published = renderToStaticMarkup(createElement(TopicCard, { topic: { ...topic, status: 'published', score: null, source: 'manual' }, pillars: [], onStatus: noop, onPillar: noop, onDelete: noop }))
  assert.doesNotMatch(published, /开始创作/)
  assert.doesNotMatch(published, /需核实/)
})
