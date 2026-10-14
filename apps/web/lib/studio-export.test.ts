import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import type { StudioDraft } from '@redscope/contracts'
import { buildPublicationBundle, createStudioZip, publicationText, sourceAttribution, studioPublicationProblems } from './studio-export.ts'
import { fetchReferenceImage, referenceAuthor, studioImageProxyUrl, watermarkReferenceImage } from './studio-reference-images.ts'

const photo = 'https://pbs.twimg.com/media/example.jpg'
const jpeg = new Uint8Array([255, 216, 255, 224, 1, 2, 3])
const draft: StudioDraft = { source: { kind: 'x', title: '', ownWork: false, id: '123', url: 'https://x.com/a/status/123', author: 'a', text: 'original', images: [], cardImages: [], references: [], mode: 'public', warnings: [] }, imageMode: 'text-only', generatedAt: '2026-10-13T00:00:00.000Z', cards: null, cardTheme: 'paper', topicId: null, copy: { summary: '摘要', imageAnalysis: [], title: '我的标题', body: '修改后的正文', tags: ['开发'], factChecks: [] } }

async function withFetch(run: () => Promise<void>, fetcher: typeof fetch) {
  const original = globalThis.fetch; globalThis.fetch = fetcher
  try { await run() } finally { globalThis.fetch = original }
}

async function withCanvas(run: (calls: string[], canvas: { width: number; height: number }, closed: () => number) => Promise<void>, options: { failure?: 'context' | 'blob' | 'decode'; width?: number; height?: number } = {}) {
  const originalDocument = globalThis.document; const originalBitmap = globalThis.createImageBitmap
  const calls: string[] = []; let closed = 0
  const context = { fillStyle: '', font: '', textBaseline: '', drawImage: () => calls.push('draw-original'), fillRect: () => calls.push('watermark-background'), measureText: (value: string) => ({ width: value.length * parseInt(context.font) / 2 }), fillText: (value: string) => calls.push(value) }
  const canvas = { width: 0, height: 0, getContext: () => options.failure === 'context' ? null : context, toBlob: (callback: (blob: Blob | null) => void) => callback(options.failure === 'blob' ? null : new Blob([new Uint8Array([137, 80, 78, 71])])) }
  globalThis.document = { createElement: () => canvas } as unknown as Document
  globalThis.createImageBitmap = async () => {
    if (options.failure === 'decode') throw new Error('decode failed')
    return { width: options.width ?? 1280, height: options.height ?? 900, close: () => { closed++ } } as ImageBitmap
  }
  try { await run(calls, canvas, () => closed) } finally { globalThis.document = originalDocument; globalThis.createImageBitmap = originalBitmap }
}

test('publication includes current edits, topics and source and rejects invalid copy', () => {
  const text = publicationText(draft)
  assert.match(text, /^我的标题\n\n修改后的正文/); assert.match(text, /#开发/); assert.match(text, /https:\/\/x.com\/a\/status\/123/)
  assert.throws(() => publicationText({ ...draft, copy: { ...draft.copy, title: '' } }))
  assert.throws(() => publicationText({ ...draft, source: { ...draft.source, author: 'a'.repeat(50), url: `https://x.com/${'a'.repeat(50)}/status/${'1'.repeat(25)}` }, copy: { ...draft.copy, body: '字'.repeat(800), tags: Array(5).fill('字'.repeat(15)) } }), /1000/)
})

test('reference author prefers actual author, falls back to manual post path and leaves unknown author empty', () => {
  assert.equal(referenceAuthor(draft.source), 'a')
  assert.equal(referenceAuthor({ ...draft.source, author: '@original' }), 'original')
  assert.equal(referenceAuthor({ ...draft.source, author: '手动提供' }), 'a')
  assert.equal(referenceAuthor({ ...draft.source, author: 'X 作者', url: 'https://x.com/i/web/status/123' }), '')
  assert.equal(referenceAuthor({ ...draft.source, author: '', url: 'invalid' }), '')
})

test('image proxy encodes supported X links and rejects external hosts and credentials', () => {
  assert.equal(studioImageProxyUrl(`${photo}?name=orig&format=jpg`), `/api/studio/image?url=${encodeURIComponent(`${photo}?name=orig&format=jpg`)}`)
  for (const url of ['https://evil.example/image', 'http://pbs.twimg.com/media/a', 'https://user@pbs.twimg.com/media/a', 'https://pbs.twimg.com:444/media/a']) assert.throws(() => studioImageProxyUrl(url), /格式/)
})

test('reference download uses authenticated same-origin proxy and checks HTTP, type, empty and oversized files', async () => {
  await withFetch(async () => { assert.deepEqual(new Uint8Array(await (await fetchReferenceImage(photo)).arrayBuffer()), jpeg) }, async (url) => { assert.equal(String(url), studioImageProxyUrl(photo)); return new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg' } }) })
  for (const response of [new Response(JSON.stringify({ error: '登录已失效' }), { status: 401 }), new Response('bad', { status: 503 }), new Response('html', { headers: { 'Content-Type': 'text/html' } }), new Response(null), new Response(new Uint8Array(8 * 1024 * 1024 + 1), { headers: { 'Content-Type': 'image/png' } })]) {
    await withFetch(async () => { await assert.rejects(fetchReferenceImage(photo)) }, async () => response)
  }
})

test('watermark preserves original dimensions and labels the original author, not RedScope', async () => {
  await withCanvas(async (calls, canvas, closed) => {
    const bytes = await watermarkReferenceImage(new Blob([jpeg], { type: 'image/jpeg' }), '@yurygok')
    assert.deepEqual([...bytes], [137, 80, 78, 71]); assert.equal(canvas.width, 1280); assert.equal(canvas.height, 900)
    assert.deepEqual(calls, ['draw-original', 'watermark-background', '来源 X · @yurygok']); assert.equal(closed(), 1)
  })
})

test('watermark rejects invalid authors, unsupported images and failed decoding/canvas/PNG with cleanup', async () => {
  const image = new Blob([jpeg], { type: 'image/jpeg' })
  for (const author of ['', 'name space', '../author', '字', 'a'.repeat(51)]) await assert.rejects(watermarkReferenceImage(image, author), /原推文作者/)
  await assert.rejects(watermarkReferenceImage(new Blob(['svg'], { type: 'image/svg+xml' }), 'author'), /图片格式/)
  for (const [failure, pattern] of [['decode', /无法解码/], ['context', /不支持/], ['blob', /PNG/]] as const) await withCanvas(async (_calls, _canvas, closed) => {
    await assert.rejects(watermarkReferenceImage(image, 'author'), pattern)
    assert.equal(closed(), failure === 'decode' ? 0 : 1)
  }, { failure })
  for (const dimensions of [{ width: 5000, height: 5000 }, { width: 0, height: 10 }, { width: 10, height: 10 }]) await withCanvas(async (_calls, _canvas, closed) => {
    await assert.rejects(watermarkReferenceImage(image, 'author'), /尺寸/); assert.equal(closed(), 1)
  }, dimensions)
})

test('ZIP is readable by unzip and uses UTF-8 filenames and correct CRC', () => {
  const bytes = createStudioZip([{ name: '文案.txt', bytes: new TextEncoder().encode('中文测试') }, { name: '01.png', bytes: new Uint8Array([1, 2, 3]) }])
  const view = new DataView(bytes.buffer); assert.equal(view.getUint32(0, true), 0x04034b50); assert.equal(view.getUint16(6, true), 0x800)
  const directory = mkdtempSync(join(tmpdir(), 'redscope-zip-'))
  try { const path = join(directory, 'test.zip'); writeFileSync(path, bytes); const result = spawnSync('unzip', ['-t', path], { encoding: 'utf8' }); assert.equal(result.status, 0, result.stdout + result.stderr) }
  finally { rmSync(directory, { recursive: true, force: true }) }
})

test('ZIP rejects empty lists, duplicates and traversal names', () => {
  assert.throws(() => createStudioZip([]))
  for (const name of ['../x', 'a/b', 'a\\b', '', '..', '\0']) assert.throws(() => createStudioZip([{ name, bytes: new Uint8Array() }]))
  const file = { name: 'a', bytes: new Uint8Array() }
  assert.throws(() => createStudioZip([file, file])); assert.throws(() => createStudioZip(Array.from({ length: 101 }, (_, i) => ({ ...file, name: String(i) }))))
})

test('bundle exports copy and source with no generated information cards or image requests when deselected', async () => {
  await withFetch(async () => {
    const bytes = await buildPublicationBundle({ ...draft, source: { ...draft.source, images: [photo] } }, { images: [] })
    const decoded = new TextDecoder().decode(bytes)
    for (const name of ['小红书文案.txt', '来源与说明.txt', '草稿.json', '修改后的正文']) assert.ok(decoded.includes(name))
    assert.doesNotMatch(decoded, /参考图\.png|参考图\.jpg/)
  }, async () => { throw new Error('must not download') })
})

test('bundle adds author-watermarked original images by default and preserves raw files when disabled', async () => {
  const sourceDraft = { ...draft, source: { ...draft.source, images: [photo] } }
  await withFetch(async () => {
    await withCanvas(async (calls) => {
      const decoded = new TextDecoder().decode(await buildPublicationBundle(sourceDraft))
      assert.ok(decoded.includes('01-参考图.png')); assert.ok(decoded.includes('来源 X · @a')); assert.ok(calls.includes('来源 X · @a'))
    })
    const bytes = await buildPublicationBundle(sourceDraft, { watermark: false })
    assert.ok(new TextDecoder().decode(bytes).includes('01-参考图.jpg'))
    assert.ok(Buffer.from(bytes).includes(Buffer.from(jpeg)))
  }, async () => new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg' } }))
  await assert.rejects(buildPublicationBundle(sourceDraft, { images: ['https://pbs.twimg.com/media/other.jpg'] }), /当前推文/)
  await assert.rejects(buildPublicationBundle(sourceDraft, { author: '' }), /原推文作者/)
})

test('publication reports exact title/body/topic problems and never rejects unpublished analysis', async () => {
  assert.deepEqual(studioPublicationProblems(draft.copy), [])
  assert.deepEqual(studioPublicationProblems({ ...draft.copy, summary: '字'.repeat(2000), imageAnalysis: ['字'.repeat(1200)] }), [])
  const edited = { ...draft, copy: { ...draft.copy, title: '字'.repeat(21), body: '字'.repeat(801) } }
  assert.match(studioPublicationProblems(edited.copy).join(';'), /标题超过 20 字符（当前 21）/)
  assert.match(studioPublicationProblems(edited.copy).join(';'), /正文超过 800 字符/)
  assert.throws(() => publicationText(edited), /调整后才能导出/); await assert.rejects(buildPublicationBundle(edited), /正文超过/)
  assert.match(studioPublicationProblems({ ...draft.copy, tags: ['#标签'] })[0], /话题.*格式/)
  assert.match(studioPublicationProblems({ ...draft.copy, tags: [] })[0], /话题.*数量不足/)
})

test('sourceAttribution labels each source kind and omits link-less pasted text', () => {
  assert.equal(sourceAttribution(draft.source), '来源：@a\nhttps://x.com/a/status/123')
  assert.equal(sourceAttribution({ ...draft.source, kind: 'github', url: 'https://github.com/a/b', id: 'a-b', title: 'a/b v1', author: 'a' }), '来源：GitHub · a/b v1\nhttps://github.com/a/b')
  assert.equal(sourceAttribution({ ...draft.source, kind: 'web', url: 'https://blog.example.com/p', id: 'web-1', title: '', author: 'blog.example.com' }), '来源：blog.example.com\nhttps://blog.example.com/p')
  assert.equal(sourceAttribution({ ...draft.source, kind: 'text', url: '', id: 'text-1', author: '手动提供' }), '')
  assert.equal(publicationText({ ...draft, source: { ...draft.source, kind: 'text', url: '', id: 'text-1', author: '手动提供' } }), '我的标题\n\n修改后的正文\n\n#开发')
})

test('referenceAuthor only resolves X handles', () => {
  assert.equal(referenceAuthor(draft.source), 'a')
  assert.equal(referenceAuthor({ ...draft.source, kind: 'web', url: 'https://x.com/a/status/123' }), '')
})

test('own-work sources publish without attribution', () => {
  const own = { ...draft, source: { ...draft.source, kind: 'github' as const, url: 'https://github.com/a/b', id: 'a-b', title: 'a/b', ownWork: true } }
  assert.equal(sourceAttribution(own.source), '')
  assert.equal(publicationText(own), '我的标题\n\n修改后的正文\n\n#开发')
})

test('bundle puts cover and cards before reference images and can leave them out', async () => {
  const cards = { cover: { title: '封面标题', subtitle: '', image: null }, cards: [{ heading: '一', points: ['要点'], image: null }, { heading: '二', points: ['要点'], image: null }] }
  const context = { font: '', fillStyle: '', textBaseline: '', measureText: (value: string) => ({ width: value.length * 10 }), fillText: () => {}, fillRect: () => {}, beginPath: () => {}, arc: () => {}, fill: () => {}, moveTo: () => {}, lineTo: () => {}, quadraticCurveTo: () => {}, closePath: () => {} }
  const originalDocument = globalThis.document
  let rendered = 0
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => context, toBlob: (callback: (blob: Blob) => void) => { rendered++; callback(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })) } }) } as unknown as Document
  try {
    await withFetch(async () => {
      const withCards = { ...draft, cards, cardTheme: 'ink' as const, source: { ...draft.source, images: [photo] } }
      const decoded = new TextDecoder().decode(await buildPublicationBundle(withCards, { watermark: false }))
      const order = ['01-封面.png', '02-卡片1.png', '03-卡片2.png', '04-参考图.jpg'].map((name) => decoded.indexOf(name))
      assert.ok(order.every((position, index) => position > 0 && (index === 0 || position > order[index - 1])), String(order))
      assert.equal(rendered, 3)
      const without = new TextDecoder().decode(await buildPublicationBundle(withCards, { watermark: false, includeCards: false }))
      assert.ok(!without.includes('封面.png') && without.includes('01-参考图.jpg'))
      assert.equal(rendered, 3)
    }, async () => new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg' } }))
  } finally { globalThis.document = originalDocument }
})

test('unfilled placeholders block publication and topic sources carry no attribution', () => {
  const topicSource = { ...draft.source, kind: 'topic' as const, url: '', id: 'topic-1', title: '选题', author: '选题库' }
  const withPlaceholders = { ...draft, source: topicSource, copy: { ...draft.copy, body: '开头【待补充：价格】，以及【待补充：上手步骤】' } }
  assert.deepEqual(studioPublicationProblems(withPlaceholders.copy), ['正文还有 2 处【待补充】需要填写真实信息'])
  assert.throws(() => publicationText(withPlaceholders), /待补充/)
  assert.equal(sourceAttribution(topicSource), '')
  assert.equal(publicationText({ ...withPlaceholders, copy: { ...withPlaceholders.copy, body: '已填好的正文' } }), '我的标题\n\n已填好的正文\n\n#开发')
  assert.deepEqual(studioPublicationProblems({ ...draft.copy, title: '【待补充：标题】' }), ['标题还有 1 处【待补充】需要填写真实信息'])
})
