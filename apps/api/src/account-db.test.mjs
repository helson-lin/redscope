import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'

const calls = []
let responder = () => ({ rows: [], rowCount: 0 })
const query = async (sql, params) => { calls.push({ sql, params }); return responder(sql, params) }
globalThis.__accountTestPool = class {
  query = query
  async connect() { return { query, release() { calls.push({ sql: 'RELEASE' }) } } }
}
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'pg' && context.parentURL?.endsWith('/db.ts')) {
    return { url: 'data:text/javascript,export const Pool=globalThis.__accountTestPool', shortCircuit: true }
  }
  return next(specifier, context)
} })
const { createTopic, deleteStudioDraft, deleteTopic, getAccountProfile, getLatestImport, getStudioDraftContent, linkStudioDraftRecord, listStudioDraftSummaries, saveStudioDraftContent, listStudioDraftRecords, listTopics, rejectStudioDraftSuggestion, saveImport, saveStudioDraftRecord, migrate, topicTitleKey, unlinkStudioDraftRecord, updateAccountProfile, updateTopic } = await import('./db.ts')
const record = { id: 'report', file_name: 'account.xlsx', file_size: 1, imported_at: '2026-10-13T00:00:00Z', source: 'xiaohongshu-30-day', total_rows: 1, date_start: '2026-10-12', date_end: '2026-10-12', warnings: [] }
const data = { id: 'report', fileName: 'account.xlsx', fileSize: 1, importedAt: '2026-10-13T00:00:00Z', source: 'xiaohongshu-30-day', sheets: [], metrics: { totalPosts: 13, videoPosts: 3, imagePosts: 0 }, trends: {}, contentItems: [], totalRows: 0, dateRange: null, warnings: [] }

test('latest account snapshot merges reports, reads publishing columns, and bounds the date range', async () => {
  calls.length = 0
  responder = (sql, params) => {
    if (sql.startsWith('SELECT * FROM imports')) return { rows: [record], rowCount: 1 }
    if (sql.includes('DISTINCT ON')) return { rows: [record, { ...record, id: 'interaction' }], rowCount: 2 }
    if (sql.includes('FROM import_metrics')) return { rows: [params[0] === 'report' ? { total_posts: 13, video_posts: 3, image_posts: 0 } : { likes: 73 }], rowCount: 1 }
    if (sql.includes('FROM imported_sheets')) return { rows: [{ name: params[0] === 'report' ? '账号总体发布数据' : '账号总体互动数据', headers: ['指标', '数值'], rows: [], valid_rows: 0, issue_rows: 0 }], rowCount: 1 }
    return { rows: [], rowCount: 0 }
  }
  assert.deepEqual((await getLatestImport('xiaohongshu-30-day')).metrics, { totalPosts: 13, videoPosts: 3, imagePosts: 0, likes: 73 })
  assert.deepEqual(calls.find(({ sql }) => sql.includes('DISTINCT ON')).params, ['xiaohongshu-30-day', '2026-10-12', '2026-10-12'])
})

test('latest import handles no records and propagates database errors', async () => {
  responder = () => ({ rows: [], rowCount: 0 })
  assert.equal(await getLatestImport(), null)
  responder = () => { throw new Error('database unavailable') }
  await assert.rejects(getLatestImport('xiaohongshu-30-day'), /database unavailable/)
})

test('saveImport persists publishing metrics including zero, and nullable omitted metrics', async () => {
  responder = () => ({ rows: [], rowCount: 0 })
  for (const metrics of [data.metrics, {}]) {
    calls.length = 0
    await saveImport({ ...data, metrics }, { origin: 'manual', contentSha256: 'hash' })
    const insert = calls.find(({ sql }) => sql.includes('INSERT INTO import_metrics'))
    assert.deepEqual(insert.params.slice(-3), metrics === data.metrics ? [13, 3, 0] : [null, null, null])
    assert.ok(calls.some(({ sql }) => sql === 'COMMIT'))
  }
})

test('saveImport rolls back and releases its connection on write failure', async () => {
  calls.length = 0
  responder = (sql) => { if (sql.includes('INSERT INTO import_metrics')) throw new Error('write failed'); return { rows: [], rowCount: 0 } }
  await assert.rejects(saveImport(data, { origin: 'manual', contentSha256: 'hash' }), /write failed/)
  assert.ok(calls.some(({ sql }) => sql === 'ROLLBACK'))
  assert.equal(calls.at(-1).sql, 'RELEASE')
  assert.ok(!calls.some(({ sql }) => sql === 'COMMIT'))
})

test('migrations add publishing columns and propagate database failure', async () => {
  calls.length = 0
  responder = () => ({ rows: [], rowCount: 0 })
  await migrate()
  assert.ok(calls.some(({ sql }) => /ADD COLUMN IF NOT EXISTS total_posts/.test(sql)))
  assert.ok(calls.some(({ sql }) => /CREATE TABLE IF NOT EXISTS account_profile/.test(sql)))
  assert.ok(calls.some(({ sql }) => /CREATE TABLE IF NOT EXISTS topics/.test(sql)))
  assert.ok(calls.some(({ sql }) => /CREATE TABLE IF NOT EXISTS studio_drafts/.test(sql) && /ADD COLUMN IF NOT EXISTS rejected_item_ids/.test(sql)))
  assert.ok(calls.some(({ sql }) => /ADD COLUMN IF NOT EXISTS content JSONB/.test(sql) && /exported_at DROP NOT NULL/.test(sql)))
  assert.ok(calls.some(({ sql }) => /CREATE TABLE IF NOT EXISTS feed_items/.test(sql) && /ALTER TABLE topics ADD COLUMN IF NOT EXISTS source_links/.test(sql)))
  assert.match(calls.at(-1).sql, /ALTER TABLE feed_items ADD COLUMN IF NOT EXISTS relevance INTEGER/)
  responder = () => { throw new Error('migration failed') }
  await assert.rejects(migrate(), /migration failed/)
})


test('PostgreSQL DATE values preserve local calendar days in date ranges and trends', async () => {
  responder = (sql) => {
    if (sql.startsWith('SELECT * FROM imports')) return { rows: [{ ...record, date_start: new Date(2026, 8, 13), date_end: new Date(2026, 9, 12) }], rowCount: 1 }
    if (sql.includes('FROM import_trend_points')) return { rows: [{ metric: 'likes', occurred_on: new Date(2026, 9, 12), value: 11, raw_value: '11' }], rowCount: 1 }
    return { rows: [], rowCount: 0 }
  }
  const result = await getLatestImport()
  assert.deepEqual(result.dateRange, { start: '2026-09-13', end: '2026-10-12' })
  assert.equal(result.trends.likes[0].date, '2026-10-12')
})

test('getAccountProfile maps stored columns and defaults a missing row to an empty profile', async () => {
  responder = () => ({ rows: [{ positioning: 'AI 工具', audience: '', goal: 'followers', stage: '', content_pillars: ['测评'], persona: '', avoid: '', benchmark_accounts: '', updated_at: '2026-10-13T00:00:00Z' }], rowCount: 1 })
  assert.deepEqual(await getAccountProfile(), { positioning: 'AI 工具', audience: '', goal: 'followers', stage: '', contentPillars: ['测评'], persona: '', avoid: '', benchmarkAccounts: '', updatedAt: '2026-10-13T00:00:00.000Z' })
  responder = () => ({ rows: [], rowCount: 0 })
  assert.deepEqual(await getAccountProfile(), { positioning: '', audience: '', goal: null, stage: '', contentPillars: [], persona: '', avoid: '', benchmarkAccounts: '', updatedAt: null })
  responder = () => { throw new Error('database unavailable') }
  await assert.rejects(getAccountProfile(), /database unavailable/)
})

test('updateAccountProfile merges a partial update into the stored profile and upserts it', async () => {
  calls.length = 0
  const stored = { positioning: '旧定位', audience: '学生', goal: null, stage: '', content_pillars: ['测评'], persona: '', avoid: '', benchmark_accounts: '', updated_at: null }
  responder = (sql, params) => sql.startsWith('INSERT INTO account_profile')
    ? { rows: [{ ...stored, positioning: params[0], content_pillars: JSON.parse(params[4]), updated_at: '2026-10-13T00:00:00Z' }], rowCount: 1 }
    : { rows: [stored], rowCount: 1 }
  const result = await updateAccountProfile({ positioning: '新定位', contentPillars: ['测评', '教程'] })
  const upsert = calls.find(({ sql }) => sql.startsWith('INSERT INTO account_profile'))
  assert.deepEqual(upsert.params, ['新定位', '学生', null, '', '["测评","教程"]', '', '', ''])
  assert.match(upsert.sql, /ON CONFLICT \(id\) DO UPDATE/)
  assert.deepEqual([result.positioning, result.audience, result.contentPillars], ['新定位', '学生', ['测评', '教程']])
})

const topicRow = { id: '00000000-0000-4000-8000-000000000001', title: 'AI 选题', title_key: 'ai选题', angle: '', rationale: '', pillar: null, note: '', status: 'idea', source: 'manual', source_item_id: null, source_item_title: null, created_at: '2026-10-13T00:00:00Z', updated_at: '2026-10-13T00:00:00Z' }
const topicInput = { title: 'AI 选题', angle: '', rationale: '', pillar: null, source: 'manual', sourceItemId: null, sourceItemTitle: null }

test('topicTitleKey ignores whitespace and case', () => {
  assert.equal(topicTitleKey(' AI  选 题 '), 'ai选题')
})

test('listTopics optionally filters by status and maps rows', async () => {
  calls.length = 0
  responder = () => ({ rows: [topicRow], rowCount: 1 })
  assert.equal((await listTopics('idea'))[0].createdAt, '2026-10-13T00:00:00.000Z')
  assert.deepEqual(calls[0].params, ['idea'])
  await listTopics()
  assert.equal(calls[1].params, undefined)
})

test('createTopic inserts with a title key and falls back to the existing active topic', async () => {
  calls.length = 0
  responder = (sql) => sql.startsWith('INSERT INTO topics') ? { rows: [topicRow], rowCount: 1 } : { rows: [], rowCount: 0 }
  const created = await createTopic(topicInput)
  assert.equal(created.created, true)
  assert.equal(calls[0].params[2], 'ai选题')
  assert.match(calls[0].sql, /ON CONFLICT \(title_key\) WHERE status <> 'dropped' DO NOTHING/)

  responder = (sql) => sql.startsWith('INSERT INTO topics') ? { rows: [], rowCount: 0 } : { rows: [topicRow], rowCount: 1 }
  const existing = await createTopic(topicInput)
  assert.deepEqual([existing.created, existing.topic.id], [false, topicRow.id])
})

test('updateTopic merges fields, returns null when missing and maps unique violations', async () => {
  calls.length = 0
  responder = (sql, params) => sql.startsWith('UPDATE topics') ? { rows: [{ ...topicRow, title: params[1], status: params[7] }], rowCount: 1 } : { rows: [topicRow], rowCount: 1 }
  const updated = await updateTopic(topicRow.id, { title: '新 标题', status: 'planned' })
  assert.deepEqual([updated.title, updated.status], ['新 标题', 'planned'])
  assert.equal(calls.find(({ sql }) => sql.startsWith('UPDATE topics')).params[2], '新标题')

  responder = () => ({ rows: [], rowCount: 0 })
  assert.equal(await updateTopic(topicRow.id, { status: 'idea' }), null)

  responder = (sql) => { if (sql.startsWith('UPDATE topics')) throw Object.assign(new Error('dup'), { code: '23505' }); return { rows: [topicRow], rowCount: 1 } }
  await assert.rejects(updateTopic(topicRow.id, { status: 'idea' }), /已存在同名选题/)
  responder = (sql) => { if (sql.startsWith('UPDATE topics')) throw new Error('database unavailable'); return { rows: [topicRow], rowCount: 1 } }
  await assert.rejects(updateTopic(topicRow.id, { status: 'idea' }), /database unavailable/)
})

test('deleteTopic reports whether a row was removed', async () => {
  responder = () => ({ rows: [], rowCount: 1 })
  assert.equal(await deleteTopic(topicRow.id), true)
  responder = () => ({ rows: [], rowCount: 0 })
  assert.equal(await deleteTopic(topicRow.id), false)
})

const draftRow = { id: '00000000-0000-4000-8000-0000000000d1', title: '草稿', source_kind: 'github', source_title: 'a/b', source_url: 'https://github.com/a/b', own_work: true, has_cards: false, topic_id: null, status: 'pending', link_method: null, link_score: null, source_item_id: null, rejected_item_ids: [], exported_at: '2026-10-13T00:00:00Z', linked_at: null, created_at: '2026-10-13T00:00:00Z', updated_at: '2026-10-13T00:00:00Z' }

test('saveStudioDraftRecord upserts without touching link fields and maps rows', async () => {
  calls.length = 0
  responder = () => ({ rows: [draftRow], rowCount: 1 })
  const saved = await saveStudioDraftRecord({ id: draftRow.id, title: '草稿', sourceKind: 'github', sourceTitle: 'a/b', sourceUrl: 'https://github.com/a/b', ownWork: true, hasCards: false, topicId: null })
  assert.deepEqual([saved.sourceKind, saved.ownWork, saved.rejectedItemIds, saved.exportedAt], ['github', true, [], '2026-10-13T00:00:00.000Z'])
  assert.match(calls[0].sql, /ON CONFLICT \(id\) DO UPDATE/)
  assert.match(calls[0].sql, /VALUES \(\$1, \$2, \$3, \$4, \$5, \$6, \$7, \$8, NOW\(\)\)/)
  assert.doesNotMatch(calls[0].sql.split('DO UPDATE')[1], /status|source_item_id|content/)
  await listStudioDraftRecords('linked')
  assert.deepEqual(calls[1].params, ['linked'])
})

test('linkStudioDraftRecord sets linked time only when linked and maps duplicate notes', async () => {
  calls.length = 0
  responder = (sql, params) => ({ rows: [{ ...draftRow, status: params[1], source_item_id: params[4], link_method: params[2], link_score: params[3] }], rowCount: 1 })
  const linked = await linkStudioDraftRecord(draftRow.id, { sourceItemId: 'n1', method: 'exact', score: 1, status: 'linked' })
  assert.deepEqual([linked.status, linked.sourceItemId, linked.linkMethod, linked.linkScore], ['linked', 'n1', 'exact', 1])
  assert.match(calls[0].sql, /CASE WHEN \$2 = 'linked' THEN NOW\(\) ELSE NULL END/)
  responder = () => ({ rows: [], rowCount: 0 })
  assert.equal(await linkStudioDraftRecord(draftRow.id, { sourceItemId: 'n1', method: 'manual', score: null, status: 'linked' }), null)
  responder = () => { throw Object.assign(new Error('dup'), { code: '23505' }) }
  await assert.rejects(linkStudioDraftRecord(draftRow.id, { sourceItemId: 'n1', method: 'manual', score: null, status: 'linked' }), /已关联到其他草稿/)
  responder = () => { throw new Error('database unavailable') }
  await assert.rejects(linkStudioDraftRecord(draftRow.id, { sourceItemId: 'n1', method: 'manual', score: null, status: 'linked' }), /database unavailable/)
})

test('rejectStudioDraftSuggestion remembers the note and only applies to suggestions; unlink resets the link', async () => {
  calls.length = 0
  responder = () => ({ rows: [{ ...draftRow, rejected_item_ids: ['n1'] }], rowCount: 1 })
  assert.deepEqual((await rejectStudioDraftSuggestion(draftRow.id)).rejectedItemIds, ['n1'])
  assert.match(calls[0].sql, /rejected_item_ids \|\| to_jsonb\(source_item_id\)/)
  assert.match(calls[0].sql, /status = 'suggested'/)
  responder = () => ({ rows: [], rowCount: 0 })
  assert.equal(await rejectStudioDraftSuggestion(draftRow.id), null)
  assert.equal(await unlinkStudioDraftRecord(draftRow.id), null)
  responder = () => ({ rows: [draftRow], rowCount: 1 })
  assert.equal((await unlinkStudioDraftRecord(draftRow.id)).status, 'pending')
})

const storedDraft = {
  id: draftRow.id, source: { kind: 'topic', url: '', id: 'topic-1', title: '选题', author: '选题库', text: '选题：A', images: [], mode: 'manual', warnings: [], ownWork: false },
  copy: { summary: 's', imageAnalysis: [], title: ' 我的草稿 ', body: '正文', tags: ['a'] }, imageMode: 'text-only', generatedAt: '2026-10-13T00:00:00.000Z', cards: null, cardTheme: 'paper', topicId: null,
}

test('saveStudioDraftContent upserts content and summary fields without touching export or link state', async () => {
  calls.length = 0
  responder = () => ({ rows: [{ ...draftRow, exported_at: null, title: '我的草稿', has_content: true }], rowCount: 1 })
  const summary = await saveStudioDraftContent(storedDraft)
  assert.deepEqual([summary.title, summary.exportedAt, summary.hasContent, summary.status], ['我的草稿', null, true, 'pending'])
  assert.equal(calls[0].params[1], '我的草稿')
  assert.deepEqual(JSON.parse(calls[0].params[8]).copy.body, '正文')
  assert.doesNotMatch(calls[0].sql.split('DO UPDATE')[1].split('RETURNING')[0], /exported_at|status|source_item_id/)
  await saveStudioDraftContent({ ...storedDraft, copy: { ...storedDraft.copy, title: ' ' } })
  assert.equal(calls[1].params[1], '选题')
})

test('draft summaries, content reads and deletes map rows and protect linked drafts', async () => {
  responder = () => ({ rows: [{ ...draftRow, has_content: false }], rowCount: 1 })
  assert.deepEqual((await listStudioDraftSummaries()).map((item) => [item.hasContent, item.exportedAt]), [[false, '2026-10-13T00:00:00.000Z']])
  responder = () => ({ rows: [{ content: storedDraft }], rowCount: 1 })
  assert.equal((await getStudioDraftContent(draftRow.id)).copy.body, '正文')
  responder = () => ({ rows: [], rowCount: 0 })
  assert.equal(await getStudioDraftContent(draftRow.id), null)

  calls.length = 0
  responder = () => ({ rows: [], rowCount: 1 })
  assert.equal(await deleteStudioDraft(draftRow.id), 'deleted')
  assert.match(calls[0].sql, /status <> 'linked'/)
  responder = (sql) => sql.startsWith('DELETE') ? { rows: [], rowCount: 0 } : { rows: [{ status: 'linked' }], rowCount: 1 }
  assert.equal(await deleteStudioDraft(draftRow.id), 'linked')
  responder = () => ({ rows: [], rowCount: 0 })
  assert.equal(await deleteStudioDraft(draftRow.id), 'missing')
})
