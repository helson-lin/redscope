import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'

const calls = []
globalThis.__ingestTest = {
  calls,
  failSave: false,
  saveImport: async (data) => { calls.push(['save', data.source]); if (globalThis.__ingestTest.failSave) throw new Error('db down') },
  uploadImportFile: async () => { calls.push(['upload']); return { bucket: 'b', key: 'k', etag: null, sha256: 'a'.repeat(64), contentType: 'text/csv' } },
  deleteImportFile: async () => { calls.push(['delete']) },
  checkContentFluctuations: async () => { calls.push(['fluctuation']) },
  runDraftMatching: async (store, notes) => { calls.push(['match', store, notes.length]); return { linked: 0, suggested: 0 } },
}
const stub = (names) => `data:text/javascript,${encodeURIComponent(names.map((name) => `export const ${name}=(...a)=>globalThis.__ingestTest.${name}(...a);`).join(''))}`
registerHooks({ resolve(specifier, context, next) {
  if (!context.parentURL?.endsWith('/ingest.ts')) return next(specifier, context)
  if (specifier === './db.ts') return { url: stub(['saveImport', 'getLatestContentSha256']), shortCircuit: true }
  if (specifier === './storage.ts') return { url: stub(['uploadImportFile', 'deleteImportFile']), shortCircuit: true }
  if (specifier === './fluctuation.ts') return { url: stub(['checkContentFluctuations']), shortCircuit: true }
  if (specifier === './published.ts') return { url: stub(['runDraftMatching']), shortCircuit: true }
  if (specifier === './published-store.ts') return { url: 'data:text/javascript,export const dbPublishedStore="db-store"', shortCircuit: true }
  return next(specifier, context)
} })
const { persistImport } = await import('./ingest.ts')

const file = { bytes: new Uint8Array([1]), contentType: 'text/csv' }
const data = (source) => ({ id: 'i1', fileName: 'notes.xlsx', fileSize: 1, importedAt: '2026-10-13T00:00:00Z', source, sheets: [], metrics: {}, trends: {}, totalRows: 0, dateRange: null, warnings: [], contentItems: [{ id: 'n1' }, { id: 'n2' }] })
const settle = () => new Promise((resolve) => setImmediate(resolve))

test('note-list imports trigger draft matching with the database store and the imported notes', async () => {
  calls.length = 0
  await persistImport(data('xiaohongshu-note-list'), file, 'manual')
  await settle()
  assert.deepEqual(calls.find(([name]) => name === 'match'), ['match', 'db-store', 2])
})

test('other imports do not trigger matching, and failed saves clean up without matching', async () => {
  calls.length = 0
  await persistImport(data('xiaohongshu-30-day'), file, 'manual')
  await settle()
  assert.equal(calls.some(([name]) => name === 'match'), false)

  calls.length = 0
  globalThis.__ingestTest.failSave = true
  try { await assert.rejects(persistImport(data('xiaohongshu-note-list'), file, 'manual'), /db down/) } finally { globalThis.__ingestTest.failSave = false }
  await settle()
  assert.deepEqual(calls.map(([name]) => name), ['upload', 'save', 'delete'])
})

test('matching failures are logged and do not fail the import', async () => {
  const errors = []
  const originalError = console.error
  console.error = (...args) => { errors.push(args) }
  const originalMatch = globalThis.__ingestTest.runDraftMatching
  globalThis.__ingestTest.runDraftMatching = async () => { throw new Error('match failed') }
  try {
    await persistImport(data('xiaohongshu-note-list'), file, 'manual')
    await settle()
    assert.ok(errors.some((args) => String(args[0]).includes('草稿与笔记关联失败')))
  } finally { console.error = originalError; globalThis.__ingestTest.runDraftMatching = originalMatch }
})
