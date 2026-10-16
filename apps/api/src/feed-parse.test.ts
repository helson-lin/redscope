import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentHash, decodeEntities, htmlToText, maxExcerptChars, normalizeUrl, parseFeed } from './feed-parse.ts'

const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<title>Blog</title><link>https://blog.example.com/</link>
<item><title><![CDATA[MCP &amp; agents]]></title><link>https://blog.example.com/mcp?utm_source=rss</link>
<dc:creator>Ada</dc:creator><pubDate>Tue, 13 Oct 2026 08:00:00 GMT</pubDate>
<description>&lt;p&gt;Short &amp;amp; sweet&lt;/p&gt;</description>
<content:encoded><![CDATA[<p>Full <b>body</b></p><script>x()</script><p>Second</p>]]></content:encoded></item>
<item><title>No link</title></item>
<item><title>Bad date</title><link>https://blog.example.com/b</link><pubDate>someday</pubDate><description>plain &amp; simple</description></item>
</channel></rss>`

const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Channel</title>
<entry><title type="html">Video &lt;b&gt;one&lt;/b&gt;</title><link rel="self" href="https://x.test/self"/><link rel="alternate" href="https://www.youtube.com/watch?v=abc"/>
<author><name>Creator</name></author><published>2026-10-12T10:00:00+00:00</published><media:description>Desc</media:description></entry>
<entry><title>Reddit post</title><link href='https://www.reddit.com/r/x/comments/1/'/><updated>2026-10-13T01:02:03Z</updated><content type="html">&lt;p&gt;hello&lt;/p&gt;</content></entry>
</feed>`

test('decodeEntities handles named and numeric entities and keeps unknown ones', () => {
  assert.equal(decodeEntities('a &amp; b &#x4E2D;&#25991; &lt;tag&gt; &bogus;'), 'a & b 中文 <tag> &bogus;')
  assert.equal(decodeEntities('&#0;'), '&#0;')
})

test('htmlToText strips scripts and tags, keeps paragraphs, and decodes escaped html', () => {
  assert.equal(htmlToText('<p>One <b>two</b></p><script>bad()</script><p>Three&nbsp;four</p>'), 'One two\nThree four')
  assert.equal(htmlToText('&lt;p&gt;Escaped &amp;amp; text&lt;/p&gt;'), 'Escaped & text')
  assert.equal(htmlToText(''), '')
})

test('parseFeed reads RSS items, prefers content:encoded and skips items without links', () => {
  const entries = parseFeed(rss)
  assert.equal(entries.length, 2)
  assert.deepEqual(entries[0], { title: 'MCP & agents', url: 'https://blog.example.com/mcp?utm_source=rss', author: 'Ada', publishedAt: '2026-10-13T08:00:00.000Z', text: 'Full body\nSecond' })
  assert.equal(entries[1].publishedAt, null)
  assert.equal(entries[1].text, 'plain & simple')
})

test('parseFeed reads Atom entries with alternate links, author names and html titles', () => {
  const [video, post] = parseFeed(atom)
  assert.deepEqual(video, { title: 'Video one', url: 'https://www.youtube.com/watch?v=abc', author: 'Creator', publishedAt: '2026-10-12T10:00:00.000Z', text: 'Desc' })
  assert.equal(post.url, 'https://www.reddit.com/r/x/comments/1/')
  assert.equal(post.author, '')
  assert.equal(post.text, 'hello')
})

test('parseFeed truncates long bodies and rejects non-feed documents', () => {
  const long = `<rss><channel><item><title>T</title><link>https://a.example.com/1</link><description>${'x'.repeat(5000)}</description></item></channel></rss>`
  assert.equal(parseFeed(long)[0].text.length, maxExcerptChars)
  assert.throws(() => parseFeed('<html><body>nope</body></html>'), /不是有效的 RSS/)
  assert.deepEqual(parseFeed('<rss><channel></channel></rss>'), [])
})

test('normalizeUrl removes tracking params, www, fragments and trailing slashes', () => {
  assert.equal(normalizeUrl('http://www.Example.com/post/?utm_source=x&b=2&a=1#top'), 'https://example.com/post?a=1&b=2')
  assert.equal(normalizeUrl('https://example.com/'), 'https://example.com')
  assert.equal(normalizeUrl(' not a url '), 'not a url')
})

test('contentHash is stable across tracking variants of the same link', () => {
  assert.equal(contentHash('https://example.com/a?utm_medium=rss'), contentHash('http://www.example.com/a/'))
  assert.notEqual(contentHash('https://example.com/a'), contentHash('https://example.com/b'))
  assert.match(contentHash('https://example.com/a'), /^[0-9a-f]{64}$/)
})
