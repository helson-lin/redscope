import { createHash } from 'node:crypto'

// RSS 2.0 / Atom 的最小解析：只取标题、链接、作者、时间和正文摘录，不依赖 XML 解析库。
// 订阅内容由网页沙箱取回，这里只做文本处理，不发起任何请求。

export type FeedEntry = { title: string; url: string; author: string; publishedAt: string | null; text: string }

/** 每条内容保留的原文摘录长度上限。 */
export const maxExcerptChars = 1500

const namedEntities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }

/**
 * 解码 XML/HTML 实体（命名实体只支持常见的几个，数字实体全部支持）。
 * @param value 含实体的文本。
 * @returns 解码后的文本；无法识别的实体原样保留。
 */
export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match
    }
    return namedEntities[code.toLowerCase()] ?? match
  })
}

/**
 * 把 HTML 片段转成纯文本：去掉脚本、样式和标签，块级标签换行，解码实体并压缩空白。
 * @param html HTML 片段（可以是已经被转义过一次的 HTML，例如 RSS description）。
 * @returns 纯文本，每个段落一行，不含空行。
 */
export function htmlToText(html: string): string {
  const decoded = /<[a-z!/]/i.test(html) ? html : decodeEntities(html)
  return decodeEntities(decoded
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(p|div|li|br|h[1-6]|blockquote|tr|section|article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

function unwrap(value: string) {
  const cdata = value.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/)
  return cdata ? cdata[1] : decodeEntities(value)
}

function tag(block: string, names: string[]): string {
  for (const name of names) {
    const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'))
    if (match) return unwrap(match[1]).trim()
  }
  return ''
}

function atomLink(block: string): string {
  const links = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)].map((match) => match[1])
  const attr = (attrs: string, name: string) => attrs.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"|\\b${name}\\s*=\\s*'([^']*)'`, 'i'))?.slice(1).find(Boolean) ?? ''
  const preferred = links.find((attrs) => !attr(attrs, 'rel') || attr(attrs, 'rel') === 'alternate') ?? links[0]
  return preferred ? decodeEntities(attr(preferred, 'href')) : ''
}

function toIso(value: string): string | null {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : new Date(time).toISOString()
}

/**
 * 解析 RSS 2.0 或 Atom 订阅。
 * @param xml 订阅原文。
 * @returns 按原文顺序排列的条目；没有标题或没有 http(s) 链接的条目会被丢弃。正文摘录不超过 maxExcerptChars。
 * @throws Error 既不是 RSS 也不是 Atom（找不到 rss/channel/feed 根元素）时。
 */
export function parseFeed(xml: string): FeedEntry[] {
  const isAtom = /<feed[\s>]/i.test(xml)
  if (!isAtom && !/<(rss|channel|rdf:RDF)[\s>]/i.test(xml)) throw new Error('不是有效的 RSS 或 Atom 订阅')
  const blocks = [...xml.matchAll(isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi)].map((match) => match[0])
  const entries: FeedEntry[] = []
  for (const block of blocks) {
    const title = htmlToText(tag(block, ['title'])).replace(/\s+/g, ' ')
    const rawUrl = isAtom ? atomLink(block) : tag(block, ['link']) || tag(block, ['guid'])
    let url = ''
    try { url = new URL(rawUrl.trim()).href } catch { /* 链接无效时丢弃条目 */ }
    if (!title || !/^https?:/.test(url)) continue
    const authorBlock = isAtom ? block.match(/<author[\s>][\s\S]*?<\/author>/i)?.[0] ?? '' : ''
    const author = htmlToText(isAtom ? tag(authorBlock, ['name']) : tag(block, ['dc:creator', 'author'])).slice(0, 200)
    const body = tag(block, isAtom ? ['content', 'summary', 'media:description'] : ['content:encoded', 'description'])
    entries.push({
      title: title.slice(0, 300),
      url: url.slice(0, 1000),
      author,
      publishedAt: toIso(tag(block, isAtom ? ['published', 'updated'] : ['pubDate', 'dc:date'])),
      text: htmlToText(body).slice(0, maxExcerptChars),
    })
  }
  return entries
}

const trackingParams = /^(utm_\w+|ref|ref_src|ref_source|source|fbclid|gclid|mc_cid|mc_eid|spm|from|share|si)$/i

/**
 * 规范化内容链接，用于跨信息源去重：统一为 https、去掉 www.、片段、跟踪参数和末尾斜杠，查询参数按名称排序。
 * @param value http(s) 链接。
 * @returns 规范化后的链接；不是合法链接时返回去掉首尾空白的原值。
 */
export function normalizeUrl(value: string): string {
  let url: URL
  try { url = new URL(value.trim()) } catch { return value.trim() }
  const params = [...url.searchParams.entries()].filter(([name]) => !trackingParams.test(name)).sort(([a], [b]) => a.localeCompare(b))
  const search = params.length ? `?${new URLSearchParams(params)}` : ''
  return `https://${url.host.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${search}`
}

/**
 * 计算内容去重键：规范化链接的 sha256（十六进制）。
 * @param url 内容链接。
 * @returns 64 位十六进制字符串；同一内容带不同跟踪参数时结果相同。
 */
export function contentHash(url: string): string {
  return createHash('sha256').update(normalizeUrl(url)).digest('hex')
}
