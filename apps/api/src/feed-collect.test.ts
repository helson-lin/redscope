import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { collectSource, fetchFeedEntries, fetchGithubEntries, fetchGithubTrendingEntries, githubReposToEntries, githubTrendingUrl, parseGithubTrending, maxEntriesPerSource, normalizeSourceTarget, recentEntries, sourceFeedUrl } from './feed-collect.ts'
import type { FeedEntry } from './feed-parse.ts'

const realFetch = globalThis.fetch
const realSandbox = process.env.WEB_SANDBOX_URL
afterEach(() => {
  globalThis.fetch = realFetch
  if (realSandbox === undefined) delete process.env.WEB_SANDBOX_URL
  else process.env.WEB_SANDBOX_URL = realSandbox
})

const now = new Date('2026-10-14T00:00:00Z')
const entry = (publishedAt: string | null, url = 'https://a.example.com/1'): FeedEntry => ({ title: 'T', url, author: '', publishedAt, text: '' })

test('normalizeSourceTarget accepts the documented forms for each kind', () => {
  assert.equal(normalizeSourceTarget('rss', ' https://blog.example.com/feed.xml '), 'https://blog.example.com/feed.xml')
  for (const value of ['LocalLLaMA', 'r/LocalLLaMA', '/r/LocalLLaMA/', 'https://www.reddit.com/r/LocalLLaMA/']) assert.equal(normalizeSourceTarget('reddit', value), 'LocalLLaMA')
  const channel = 'UC' + 'a'.repeat(22)
  assert.equal(normalizeSourceTarget('youtube', `https://www.youtube.com/channel/${channel}`), channel)
  assert.equal(normalizeSourceTarget('hackernews', ''), '100')
  assert.equal(normalizeSourceTarget('hackernews', '050'), '50')
  assert.equal(normalizeSourceTarget('github', '  topic:llm   language:typescript '), 'topic:llm language:typescript')
  assert.equal(normalizeSourceTarget('github', ''), '')
})

test('normalizeSourceTarget rejects malformed targets with guidance', () => {
  assert.throws(() => normalizeSourceTarget('rss', 'blog.example.com'), /完整的 RSS/)
  assert.throws(() => normalizeSourceTarget('rss', 'ftp://example.com/feed'), /http/)
  assert.throws(() => normalizeSourceTarget('reddit', 'r/a b'), /子版块/)
  assert.throws(() => normalizeSourceTarget('youtube', '@somebody'), /频道 ID/)
  assert.throws(() => normalizeSourceTarget('hackernews', '-1'), /最低分数/)
  assert.throws(() => normalizeSourceTarget('github', 'topic:llm&x=1'), /GitHub 搜索条件/)
})

test('sourceFeedUrl maps RSS-backed kinds to their feed urls and github to null', () => {
  assert.equal(sourceFeedUrl('rss', 'https://x.example.com/rss'), 'https://x.example.com/rss')
  assert.equal(sourceFeedUrl('reddit', 'LocalLLaMA'), 'https://www.reddit.com/r/LocalLLaMA/top/.rss?t=day')
  assert.equal(sourceFeedUrl('youtube', 'UCabc'), 'https://www.youtube.com/feeds/videos.xml?channel_id=UCabc')
  assert.equal(sourceFeedUrl('hackernews', '200'), 'https://hnrss.org/frontpage?points=200')
  assert.equal(sourceFeedUrl('github', ''), null)
})

test('githubReposToEntries formats repositories and drops incomplete ones', () => {
  const entries = githubReposToEntries({ items: [
    { full_name: 'acme/tool', html_url: 'https://github.com/acme/tool', description: 'A tool', stargazers_count: 321, language: 'TypeScript', topics: ['mcp'], created_at: '2026-10-10T00:00:00Z', owner: { login: 'acme' } },
    { full_name: 'no/url' },
    { full_name: 'evil/link', html_url: 'https://evil.example.com/' },
  ] })
  assert.deepEqual(entries, [{ title: 'acme/tool：A tool', url: 'https://github.com/acme/tool', author: 'acme', publishedAt: '2026-10-10T00:00:00.000Z', text: 'A tool\n★ 321，主要语言 TypeScript\n话题：mcp' }])
  assert.deepEqual(githubReposToEntries(null), [])
})

test('recentEntries drops old entries, keeps undated ones and caps the count', () => {
  assert.equal(recentEntries([entry('2026-09-01T00:00:00Z'), entry(null), entry('2026-10-13T00:00:00Z')], now).length, 2)
  assert.equal(recentEntries(Array.from({ length: 50 }, () => entry(null)), now).length, maxEntriesPerSource)
})

test('fetchFeedEntries reads feeds through the sandbox and surfaces its errors', async () => {
  process.env.WEB_SANDBOX_URL = 'http://sandbox.test'
  const calls: Array<[string, RequestInit]> = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push([url, init])
    return new Response(JSON.stringify({ url: 'https://f.example.com', content: '<rss><channel><item><title>A</title><link>https://f.example.com/a</link></item></channel></rss>' }))
  }) as typeof fetch
  const entries = await fetchFeedEntries('https://f.example.com/rss')
  assert.equal(entries[0].url, 'https://f.example.com/a')
  assert.equal(calls[0][0], 'http://sandbox.test/feed')
  assert.deepEqual(JSON.parse(String(calls[0][1].body)), { url: 'https://f.example.com/rss' })

  globalThis.fetch = (async () => new Response(JSON.stringify({ error: '不是 RSS 或 Atom 订阅' }), { status: 400 })) as unknown as typeof fetch
  await assert.rejects(fetchFeedEntries('https://f.example.com/rss'), /不是 RSS/)
  delete process.env.WEB_SANDBOX_URL
  await assert.rejects(fetchFeedEntries('https://f.example.com/rss'), /WEB_SANDBOX_URL/)
})

test('fetchGithubEntries searches recently created repositories by stars', async () => {
  let requested = ''
  globalThis.fetch = (async (url: string) => {
    requested = url
    return new Response(JSON.stringify({ items: [{ full_name: 'a/b', html_url: 'https://github.com/a/b' }] }))
  }) as typeof fetch
  const entries = await collectSource({ kind: 'github', target: 'topic:llm' }, now)
  assert.equal(entries.length, 1)
  assert.match(decodeURIComponent(requested), /^https:\/\/api\.github\.com\/search\/repositories\?q=created:>2026-10-07 stars:>20 topic:llm&sort=stars/)
  globalThis.fetch = (async () => new Response('', { status: 403 })) as unknown as typeof fetch
  await assert.rejects(fetchGithubEntries('', now), /频率限制/)
})

// 按 2026-10 github.com/trending 的页面结构精简的片段
const trendingRow = (path: string, extra = '') => `<article class="Box-row">
  <div class="float-right d-flex"><a href="/login?return_to=%2F${path}" class="btn">Star</a></div>
  <h2 class="h3 lh-condensed"><a data-hydro-click="{}" href="/${path}" class="Link"><svg></svg><span class="text-normal">${path.split('/')[0]} /</span> ${path.split('/')[1]}</a></h2>
  ${extra}
  <div class="f6 color-fg-muted mt-2">
    <span class="d-inline-block"><span class="repo-language-color"></span><span itemprop="programmingLanguage">TypeScript</span></span>
    <a href="/${path}/stargazers" class="Link"><svg></svg>
      12,345</a>
    <a href="/${path}/forks" class="Link"><svg></svg> 678</a>
    <span class="d-inline-block float-sm-right"><svg></svg>
      1,234 stars today
</span>
  </div>
</article>`
const trendingHtml = `<html><body>${trendingRow('acme/agent-kit', '<p class="col-9 color-fg-muted my-1 tmp-pr-4">\n  Build agents &amp; tools fast.\n</p>')}${trendingRow('solo/no-desc')}</body></html>`

test('normalizeSourceTarget accepts GitHub Trending language and period in any order', () => {
  assert.equal(normalizeSourceTarget('github_trending', ''), 'daily')
  assert.equal(normalizeSourceTarget('github_trending', ' Weekly  TypeScript '), 'typescript weekly')
  assert.equal(normalizeSourceTarget('github_trending', 'c++'), 'c++ daily')
  assert.throws(() => normalizeSourceTarget('github_trending', 'go rust'), /语言 周期/)
  assert.throws(() => normalizeSourceTarget('github_trending', 'daily weekly'), /语言 周期/)
  assert.throws(() => normalizeSourceTarget('github_trending', 'py/thon'), /语言 周期/)
})

test('githubTrendingUrl builds the trending page url with encoded language', () => {
  assert.equal(githubTrendingUrl('daily'), 'https://github.com/trending?since=daily')
  assert.equal(githubTrendingUrl('typescript weekly'), 'https://github.com/trending/typescript?since=weekly')
  assert.equal(githubTrendingUrl('c# monthly'), 'https://github.com/trending/c%23?since=monthly')
  assert.equal(sourceFeedUrl('github_trending', 'daily'), null)
})

test('parseGithubTrending extracts repositories, descriptions and star stats', () => {
  const entries = parseGithubTrending(trendingHtml)
  assert.deepEqual(entries[0], {
    title: 'acme/agent-kit：Build agents & tools fast.',
    url: 'https://github.com/acme/agent-kit',
    author: 'acme',
    publishedAt: null,
    text: 'Build agents & tools fast.\n★ 12,345，今日新增 1,234，主要语言 TypeScript',
  })
  assert.equal(entries[1].title, 'solo/no-desc')
  assert.equal(entries[1].text, '★ 12,345，今日新增 1,234，主要语言 TypeScript')
  assert.deepEqual(parseGithubTrending('<html></html>'), [])
  assert.match(parseGithubTrending(trendingRow('a/b').replace('stars today', 'stars this week'))[0].text, /本周新增 1,234/)
})

test('fetchGithubTrendingEntries requests the fixed trending url and reports failures', async () => {
  let requested = ''
  globalThis.fetch = (async (url: string) => { requested = url; return new Response(trendingHtml) }) as typeof fetch
  const entries = await collectSource({ kind: 'github_trending', target: 'typescript weekly' }, now)
  assert.equal(requested, 'https://github.com/trending/typescript?since=weekly')
  assert.equal(entries.length, 2)
  globalThis.fetch = (async () => new Response('', { status: 404 })) as unknown as typeof fetch
  await assert.rejects(fetchGithubTrendingEntries('nolang daily'), /没有这个语言/)
  globalThis.fetch = (async () => new Response('<html>changed</html>')) as unknown as typeof fetch
  await assert.rejects(fetchGithubTrendingEntries('daily'), /没有从 GitHub Trending 页面解析到仓库/)
  globalThis.fetch = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
  await assert.rejects(fetchGithubTrendingEntries('daily'), /暂时无法访问/)
})
