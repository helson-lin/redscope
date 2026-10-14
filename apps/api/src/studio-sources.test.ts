import assert from 'node:assert/strict'
import { test } from 'node:test'
import { studioDraftSchema, studioRequestSchema, studioSourceSchema } from '@redscope/contracts'
import { extractReadmeImages, githubRequest, maxReadmeImages, maxSourceText, parseGithubUrl, readGithubSource, readTextSource, readTopicSource, readWebSource } from './studio-sources.ts'

async function withFetch(responder: typeof fetch, run: () => Promise<void>, env: Record<string, string | undefined> = {}) {
  const originalFetch = globalThis.fetch
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]))
  for (const [key, value] of Object.entries(env)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  globalThis.fetch = responder
  try { await run() } finally {
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  }
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const repo = { full_name: 'helson-lin/fanbar', description: 'Mac 菜单栏实时风扇转速', stargazers_count: 120, language: 'Swift', homepage: null, topics: ['macos', 'menubar'] }

test('parseGithubUrl canonicalizes repos, subpaths and releases', () => {
  assert.deepEqual(parseGithubUrl('https://github.com/helson-lin/fanbar'), { owner: 'helson-lin', repo: 'fanbar', release: null, url: 'https://github.com/helson-lin/fanbar' })
  assert.equal(parseGithubUrl('https://www.github.com/a/b.git').repo, 'b')
  assert.equal(parseGithubUrl('https://github.com/a/b/tree/main/src').url, 'https://github.com/a/b')
  assert.deepEqual(parseGithubUrl('https://github.com/a/b/releases/tag/v1.2.0').release, 'v1.2.0')
  assert.equal(parseGithubUrl('https://github.com/a/b/releases/latest').url, 'https://github.com/a/b/releases/latest')
})

test('parseGithubUrl rejects other hosts, schemes, credentials and non-repo paths', () => {
  for (const value of ['bad', 'http://github.com/a/b', 'https://github.com.evil.com/a/b', 'https://u@github.com/a/b', 'https://github.com:444/a/b', 'https://github.com/a', 'https://gist.github.com/a/b', 'https://github.com/-a/b', 'https://github.com/a/..']) {
    assert.throws(() => parseGithubUrl(value), value)
  }
})

test('readGithubSource combines repo, release notes and cleaned README', async () => {
  const requests: Array<{ url: string; headers: Record<string, string> }> = []
  await withFetch(async (input, init) => {
    const url = String(input)
    requests.push({ url, headers: init?.headers as Record<string, string> })
    if (url.endsWith('/readme')) return new Response('# FanBar\n<!-- hidden -->\n![shot](a.png)\n实时显示风扇转速。')
    if (url.endsWith('/releases/tags/v1.2.0')) return json({ name: '温控曲线', tag_name: 'v1.2.0', published_at: '2026-10-01T00:00:00Z', body: '- 支持温控曲线' })
    return json(repo)
  }, async () => {
    const source = await readGithubSource('https://github.com/helson-lin/fanbar/releases/tag/v1.2.0')
    assert.equal(source.kind, 'github')
    assert.equal(source.id, 'helson-lin-fanbar-v1.2.0')
    assert.equal(source.title, 'helson-lin/fanbar v1.2.0')
    assert.equal(source.author, 'helson-lin')
    assert.match(source.text, /仓库：helson-lin\/fanbar（★ 120），主要语言 Swift/)
    assert.match(source.text, /Release：温控曲线（v1\.2\.0，发布于 2026-10-01）\n- 支持温控曲线/)
    assert.match(source.text, /README：\n# FanBar\n\n实时显示风扇转速。/)
    assert.doesNotMatch(source.text, /hidden|a\.png/)
    assert.deepEqual(source.cardImages, ['https://raw.githubusercontent.com/helson-lin/fanbar/HEAD/a.png'])
  }, { GITHUB_TOKEN: 'gh-test' })
  assert.ok(requests.every(({ url }) => url.startsWith('https://api.github.com/repos/helson-lin/fanbar')))
  assert.equal(requests[0].headers.Authorization, 'Bearer gh-test')
})

test('readGithubSource warns about missing releases and README, and truncates long README', async () => {
  await withFetch(async (input) => {
    const url = String(input)
    if (url.endsWith('/readme')) return new Response('长'.repeat(30000))
    if (url.includes('/releases/')) return json({}, 404)
    return json(repo)
  }, async () => {
    const source = await readGithubSource('https://github.com/a/b/releases/latest')
    assert.ok(source.text.length <= maxSourceText)
    assert.match(source.warnings.join(), /还没有发布任何 Release/)
    assert.match(source.warnings.join(), /README 较长/)
  }, { GITHUB_TOKEN: undefined })
  await withFetch(async (input) => String(input).endsWith('/readme') ? json({}, 404) : json(repo), async () => {
    assert.match((await readGithubSource('https://github.com/a/b')).warnings.join(), /没有 README/)
  })
})

test('readGithubSource maps missing repos, rate limits, failures and empty repos to actionable errors', async () => {
  await withFetch(async () => json({}, 404), async () => { await assert.rejects(readGithubSource('https://github.com/a/b'), /不存在或为私有/) })
  await withFetch(async () => json({}, 403), async () => { await assert.rejects(readGithubSource('https://github.com/a/b'), /GITHUB_TOKEN/) })
  await withFetch(async () => json({}, 502), async () => { await assert.rejects(readGithubSource('https://github.com/a/b'), /HTTP 502/) })
  await withFetch(async (input) => String(input).endsWith('/readme') ? json({}, 404) : json({ full_name: 'a/b' }), async () => {
    await assert.rejects(readGithubSource('https://github.com/a/b'), /粘贴文本/)
  })
  await assert.rejects(readGithubSource('https://example.com/a/b'), /仅支持/)
})

test('readWebSource reads through the sandbox and reports failures with a paste-text fallback', async () => {
  const article = '这是一篇关于 AI 写作工作流的文章，介绍了从选题、素材整理到成稿的完整流程。'.repeat(2)
  let sandboxBody: unknown
  await withFetch(async (input, init) => {
    assert.equal(String(input), 'http://sandbox.test/fetch')
    sandboxBody = JSON.parse(String(init?.body))
    return json({ url: 'https://blog.example.com/post?id=1', title: 'AI 写作工作流', content: article })
  }, async () => {
    const source = await readWebSource('https://blog.example.com/post?id=1')
    assert.deepEqual(sandboxBody, { url: 'https://blog.example.com/post?id=1' })
    assert.deepEqual([source.kind, source.title, source.author, source.mode], ['web', 'AI 写作工作流', 'blog.example.com', 'public'])
    assert.match(source.id, /^web-[0-9a-f]{16}$/)
  }, { WEB_SANDBOX_URL: 'http://sandbox.test' })

  await withFetch(async () => json({ url: 'https://a.example', title: 't', content: '太短' }), async () => {
    await assert.rejects(readWebSource('https://a.example'), /足够的网页正文/)
  }, { WEB_SANDBOX_URL: 'http://sandbox.test' })
  await withFetch(async () => json({ error: '目标地址不是公网地址' }, 400), async () => {
    await assert.rejects(readWebSource('https://a.example'), /目标地址不是公网地址.*粘贴文本/)
  }, { WEB_SANDBOX_URL: 'http://sandbox.test' })
  await withFetch(async () => json({}), async () => {
    await assert.rejects(readWebSource('https://a.example'), /沙箱尚未配置/)
  }, { WEB_SANDBOX_URL: undefined })
  await assert.rejects(readWebSource('ftp://a.example'), /http/)
  await assert.rejects(readWebSource('not a url'), /完整的网页链接/)
})

test('readTextSource accepts optional attribution links and rejects empty or invalid input', () => {
  const plain = readTextSource({ text: '  我的笔记  ', url: '' })
  assert.deepEqual([plain.kind, plain.url, plain.author, plain.text, plain.mode], ['text', '', '手动提供', '我的笔记', 'manual'])
  assert.equal(readTextSource({ text: '我的笔记', url: '' }).id, plain.id)
  assert.equal(readTextSource({ text: '笔记', url: 'https://docs.example.com/a' }).author, 'docs.example.com')
  assert.throws(() => readTextSource({ text: ' ', url: '' }), /粘贴素材正文/)
  assert.throws(() => readTextSource({ text: '笔记', url: 'nope' }), /来源链接格式/)
  assert.throws(() => readTextSource({ text: '笔记', url: 'javascript:alert(1)' }), /http/)
})

test('request and source schemas enforce per-kind rules and keep legacy drafts readable', () => {
  assert.equal(studioRequestSchema.parse({ url: 'https://x.com/a/status/1' }).kind, 'x')
  assert.equal(studioRequestSchema.safeParse({ kind: 'github' }).success, false)
  assert.equal(studioRequestSchema.safeParse({ kind: 'text' }).success, false)
  assert.equal(studioRequestSchema.safeParse({ kind: 'text', text: '内容' }).success, true)
  assert.equal(studioRequestSchema.safeParse({ kind: 'web', url: 'https://a.example', images: ['https://pbs.twimg.com/media/a.jpg'] }).success, false)

  const legacy = { url: 'https://x.com/a/status/1', id: '1', author: 'a', text: '原文', images: [], mode: 'public', warnings: [] }
  assert.deepEqual([studioSourceSchema.parse(legacy).kind, studioSourceSchema.parse(legacy).title], ['x', ''])
  assert.equal(studioDraftSchema.safeParse({ source: legacy, copy: { summary: 's', imageAnalysis: [], title: 't', body: 'b', tags: ['a'] }, imageMode: 'text-only', generatedAt: '2026-10-13T00:00:00.000Z' }).success, true)
  assert.equal(studioSourceSchema.safeParse({ ...legacy, kind: 'x', url: 'https://example.com' }).success, false)
  assert.equal(studioSourceSchema.safeParse({ ...legacy, kind: 'web', url: '', id: 'web-1' }).success, false)
  assert.equal(studioSourceSchema.safeParse({ ...legacy, kind: 'text', url: '', id: 'text-1' }).success, true)
  assert.equal(studioSourceSchema.safeParse({ ...legacy, kind: 'github', url: 'https://github.com/a/b', id: 'a-b', images: ['https://pbs.twimg.com/media/a.jpg'] }).success, false)
})

test('readTopicSource turns a topic brief into a link-less source titled by the topic', () => {
  const source = readTopicSource({ text: '选题：实测 3 款 AI 选题工具\n切入角度：同题对比' })
  assert.deepEqual([source.kind, source.url, source.title, source.author, source.mode], ['topic', '', '实测 3 款 AI 选题工具', '选题库', 'manual'])
  assert.match(source.id, /^topic-[0-9a-f]{16}$/)
  assert.match(source.warnings.join(), /【待补充】/)
  assert.throws(() => readTopicSource({ text: '  ' }), /选题说明/)
  assert.equal(studioRequestSchema.safeParse({ kind: 'topic' }).success, false)
  assert.equal(studioRequestSchema.safeParse({ kind: 'topic', text: '选题：A' }).success, true)
  assert.equal(studioSourceSchema.safeParse({ ...source }).success, true)
})

test('extractReadmeImages resolves screenshots and drops badges, SVGs, escapes and foreign hosts', () => {
  const markdown = [
    '<img src="Assets/icon.png" width="120">',
    '<img src="https://img.shields.io/badge/license-MIT-blue">',
    '![menu](docs/screenshots/menu.jpg)',
    '![spaced](./docs/a%20b.png "title")',
    '![blob](https://github.com/o/r/blob/main/x.webp)',
    '![raw](https://raw.githubusercontent.com/o/r/main/y.gif)',
    '![escape](../secret.png)', '![svg](logo.svg)', '![foreign](https://evil.example/x.png)', '![bad](%E0%A4%A.png)',
    '![dup](docs/screenshots/menu.jpg)', '![data](data:image/png;base64,AAAA)',
  ].join('\n')
  assert.deepEqual(extractReadmeImages(markdown, 'helson-lin', 'FanBar', 'main'), [
    'https://raw.githubusercontent.com/helson-lin/FanBar/main/Assets/icon.png',
    'https://raw.githubusercontent.com/helson-lin/FanBar/main/docs/screenshots/menu.jpg',
    'https://raw.githubusercontent.com/helson-lin/FanBar/main/docs/a%20b.png',
    'https://raw.githubusercontent.com/o/r/main/x.webp',
    'https://raw.githubusercontent.com/o/r/main/y.gif',
  ])
  const many = Array.from({ length: 12 }, (_, i) => `![s${i}](shot-${i}.png)`).join('\n')
  assert.equal(extractReadmeImages(many, 'o', 'r', 'main').length, maxReadmeImages)
  assert.deepEqual(extractReadmeImages('没有图片', 'o', 'r', 'main'), [])
})

test('githubRequest sends the api headers, returns null for 404 and reports rate limits', async (t) => {
  const seen: Array<{ url: string; headers: Record<string, string> }> = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    seen.push({ url, headers: init.headers as Record<string, string> })
    if (url.endsWith('/missing')) return new Response('', { status: 404 })
    if (url.endsWith('/limited')) return new Response('', { status: 429 })
    return new Response('{"ok":true}')
  })
  assert.equal(await githubRequest('/repos/a/b', 'application/vnd.github+json'), '{"ok":true}')
  assert.equal(seen[0].url, 'https://api.github.com/repos/a/b')
  assert.equal(seen[0].headers.Accept, 'application/vnd.github+json')
  assert.equal(await githubRequest('/missing', 'application/vnd.github+json'), null)
  await assert.rejects(githubRequest('/limited', 'application/vnd.github+json'), /频率限制/)
})
