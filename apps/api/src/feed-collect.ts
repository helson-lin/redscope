import type { FeedSource, FeedSourceKind } from '@redscope/contracts'
import { decodeEntities, parseFeed, maxExcerptChars, type FeedEntry } from './feed-parse.ts'
import { githubRequest } from './studio-sources.ts'

// 按信息源类型取回内容。RSS 类（含 Reddit、YouTube、Hacker News 的订阅地址）经隔离的网页沙箱读取，
// 本服务不直接访问用户填写的地址；GitHub 只请求官方搜索接口和固定的 github.com/trending 页面。

/** 每个信息源每次最多入库的条数。 */
export const maxEntriesPerSource = 30

/** 超过这个天数的旧内容不入库。 */
export const maxEntryAgeDays = 7

/**
 * 校验并规范化信息源的「目标」字段。
 * @param kind 信息源类型。
 * @param target 用户填写的值：rss 为订阅链接；reddit 为子版块名、r/名称或版块链接；youtube 为频道 ID 或 /channel/ 链接；
 * hackernews 为最低分数（空表示 100）；github 为附加的搜索条件（可为空）；github_trending 为「语言 周期」，两者都可省略。
 * @returns 规范化后的目标（rss 为完整链接，reddit 为版块名，youtube 为频道 ID，hackernews 为分数字符串，github 为去除多余空白的条件，
 * github_trending 为小写的「语言 周期」或只有周期，如 `typescript weekly`、`daily`）。
 * @throws Error 值不符合该类型的格式时，错误信息说明正确写法。
 */
export function normalizeSourceTarget(kind: FeedSourceKind, target: string): string {
  const value = target.trim()
  switch (kind) {
    case 'rss': {
      let url: URL
      try { url = new URL(value) } catch { throw new Error('请填写完整的 RSS 订阅链接') }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('RSS 订阅只支持公开的 http:// 或 https:// 链接')
      return url.href
    }
    case 'reddit': {
      const name = value.match(/^(?:https?:\/\/(?:www\.|old\.)?reddit\.com)?\/?(?:r\/)?([A-Za-z0-9_]{2,21})\/?$/)?.[1]
      if (!name) throw new Error('请填写子版块名，例如 LocalLLaMA 或 r/LocalLLaMA')
      return name
    }
    case 'youtube': {
      const id = value.match(/^(?:https?:\/\/(?:www\.)?youtube\.com\/channel\/)?(UC[A-Za-z0-9_-]{22})\/?$/)?.[1]
      if (!id) throw new Error('请填写 UC 开头的频道 ID（频道页「分享频道」→「复制频道 ID」），暂不支持 @用户名')
      return id
    }
    case 'hackernews': {
      if (!value) return '100'
      if (!/^\d{1,4}$/.test(value)) throw new Error('Hacker News 请填写最低分数（0-9999 的整数）')
      return String(Number(value))
    }
    case 'github': {
      const query = value.replace(/\s+/g, ' ')
      if (query.length > 200 || /[^\w\s:.+#-]/.test(query)) throw new Error('GitHub 搜索条件只能包含字母、数字和 : . + # -，例如 topic:llm language:typescript')
      return query
    }
    case 'github_trending': {
      const tokens = value.toLowerCase().split(/\s+/).filter(Boolean)
      const periods = tokens.filter((token) => trendingPeriods.includes(token as TrendingPeriod))
      const languages = tokens.filter((token) => !trendingPeriods.includes(token as TrendingPeriod))
      if (periods.length > 1 || languages.length > 1 || languages.some((language) => !/^[a-z0-9+#._-]{1,40}$/.test(language))) {
        throw new Error('GitHub Trending 请填写「语言 周期」，例如 typescript weekly；语言和周期（daily/weekly/monthly）都可省略')
      }
      return [...languages, periods[0] ?? 'daily'].join(' ')
    }
  }
}

const trendingPeriods = ['daily', 'weekly', 'monthly'] as const
type TrendingPeriod = typeof trendingPeriods[number]

/**
 * 得到 GitHub Trending 页面地址。
 * @param target 已规范化的「语言 周期」或「周期」。
 * @returns 例如 https://github.com/trending/typescript?since=weekly；没有语言时为全部语言。
 */
export function githubTrendingUrl(target: string): string {
  const tokens = target.split(' ').filter(Boolean)
  const period = tokens.find((token) => trendingPeriods.includes(token as TrendingPeriod)) ?? 'daily'
  const language = tokens.find((token) => !trendingPeriods.includes(token as TrendingPeriod))
  return `https://github.com/trending${language ? `/${encodeURIComponent(language)}` : ''}?since=${period}`
}

const stripTags = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()

/**
 * 解析 GitHub Trending 页面。
 * @param html 页面 HTML。
 * @returns 每个上榜仓库一条，标题为「owner/repo：简介」，正文包含简介、总星数、周期内新增星数和语言；没有发布时间（publishedAt 为 null）。
 * 页面结构变化导致找不到仓库时返回空数组。不做 I/O。
 */
export function parseGithubTrending(html: string): FeedEntry[] {
  const rows = html.match(/<article class="Box-row"[\s\S]*?<\/article>/g) ?? []
  return rows.flatMap((row) => {
    const path = row.match(/<h2[^>]*>[\s\S]*?href="\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)"/)?.[1]
    if (!path) return []
    const [owner] = path.split('/')
    const description = stripTags(row.match(/<p class="[^"]*color-fg-muted[^"]*">([\s\S]*?)<\/p>/)?.[1] ?? '')
    const language = stripTags(row.match(/itemprop="programmingLanguage">([\s\S]*?)<\/span>/)?.[1] ?? '')
    const stars = stripTags(row.match(/href="\/[^"]+\/stargazers"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '')
    const gained = stripTags(row.match(/class="d-inline-block float-sm-right">([\s\S]*?)<\/span>/)?.[1] ?? '')
      .replace(/stars? today/, '今日').replace(/stars? this week/, '本周').replace(/stars? this month/, '本月')
    const stats = [stars && `★ ${stars}`, gained && `${gained.replace(/^([\d,]+)\s*(\S+)$/, '$2新增 $1')}`, language && `主要语言 ${language}`].filter(Boolean).join('，')
    return [{
      title: `${path}${description ? `：${description}` : ''}`.slice(0, 300),
      url: `https://github.com/${path}`,
      author: owner,
      publishedAt: null,
      text: [description, stats].filter(Boolean).join('\n').slice(0, maxExcerptChars),
    }]
  })
}

/**
 * 读取 GitHub Trending 页面并解析。
 * @param target 已规范化的「语言 周期」。
 * @returns 上榜仓库条目（通常 25 个以内）。
 * @throws Error 请求失败、超时、语言不存在（404）、返回过大，或页面里一个仓库都解析不到时。
 * @remarks 只请求固定的 github.com/trending 地址，15 秒超时，不跟随重定向。
 */
export async function fetchGithubTrendingEntries(target: string): Promise<FeedEntry[]> {
  let response: Response
  try {
    response = await fetch(githubTrendingUrl(target), { headers: { 'User-Agent': 'RedScope', Accept: 'text/html' }, redirect: 'error', signal: AbortSignal.timeout(15_000) })
  } catch { throw new Error('GitHub Trending 页面暂时无法访问，请稍后重试') }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error(response.status === 404 ? 'GitHub Trending 没有这个语言，请检查语言名称' : `GitHub Trending 请求失败（HTTP ${response.status}）`)
  }
  const html = await response.text()
  if (html.length > 3_000_000) throw new Error('GitHub Trending 页面过大')
  const entries = parseGithubTrending(html)
  if (!entries.length) throw new Error('没有从 GitHub Trending 页面解析到仓库：该语言暂时没有上榜项目，或页面结构已变化')
  return entries
}

/**
 * 得到 RSS 类信息源的订阅地址。
 * @param kind 信息源类型。
 * @param target 已规范化的目标。
 * @returns 订阅地址；github 与 github_trending 没有订阅地址，返回 null。Reddit 取当天热门，Hacker News 取首页中分数不低于 target 的内容。
 */
export function sourceFeedUrl(kind: FeedSourceKind, target: string): string | null {
  switch (kind) {
    case 'rss': return target
    case 'reddit': return `https://www.reddit.com/r/${target}/top/.rss?t=day`
    case 'youtube': return `https://www.youtube.com/feeds/videos.xml?channel_id=${target}`
    case 'hackernews': return `https://hnrss.org/frontpage?points=${target || '100'}`
    case 'github':
    case 'github_trending': return null
  }
}

/**
 * 通过网页沙箱读取并解析订阅。
 * @param url 订阅地址。
 * @returns 解析后的条目。
 * @throws Error 未配置 WEB_SANDBOX_URL、沙箱不可用、目标不是公开地址、返回的不是 RSS/Atom 时。
 */
export async function fetchFeedEntries(url: string): Promise<FeedEntry[]> {
  const sandboxUrl = process.env.WEB_SANDBOX_URL
  if (!sandboxUrl) throw new Error('网页读取沙箱尚未配置（WEB_SANDBOX_URL），无法采集 RSS')
  let response: Response
  try {
    response = await fetch(`${sandboxUrl}/feed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(20_000),
    })
  } catch { throw new Error('网页沙箱暂时无法访问，请稍后重试') }
  const payload = await response.json().catch(() => null) as { content?: unknown; error?: unknown } | null
  if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : '订阅读取失败')
  if (typeof payload?.content !== 'string') throw new Error('网页沙箱返回格式不正确')
  return parseFeed(payload.content)
}

type GithubSearchRepo = { full_name?: string; html_url?: string; description?: string | null; stargazers_count?: number; language?: string | null; topics?: string[]; created_at?: string; owner?: { login?: string } }

/**
 * 把 GitHub 搜索结果整理成条目。
 * @param payload search/repositories 接口返回的 JSON。
 * @returns 每个仓库一条，标题为「owner/repo：简介」，正文包含星数、语言和话题；缺少名称或链接的仓库被丢弃。
 */
export function githubReposToEntries(payload: unknown): FeedEntry[] {
  const items = (payload as { items?: GithubSearchRepo[] } | null)?.items
  if (!Array.isArray(items)) return []
  return items.flatMap((repo) => {
    if (!repo.full_name || !repo.html_url?.startsWith('https://github.com/')) return []
    const lines = [
      repo.description ?? '',
      `★ ${repo.stargazers_count ?? 0}${repo.language ? `，主要语言 ${repo.language}` : ''}`,
      ...(repo.topics?.length ? [`话题：${repo.topics.join('、')}`] : []),
    ].filter(Boolean)
    return [{
      title: `${repo.full_name}${repo.description ? `：${repo.description}` : ''}`.slice(0, 300),
      url: repo.html_url,
      author: repo.owner?.login ?? repo.full_name.split('/')[0],
      publishedAt: repo.created_at && !Number.isNaN(Date.parse(repo.created_at)) ? new Date(repo.created_at).toISOString() : null,
      text: lines.join('\n').slice(0, maxExcerptChars),
    }]
  })
}

/**
 * 用 GitHub 搜索接口找最近 maxEntryAgeDays 天内创建、星数最多的仓库，近似 GitHub Trending。
 * @param query 附加搜索条件（可为空）。
 * @param now 参考时间。
 * @returns 至多 20 个仓库条目，按星数降序。
 * @throws Error GitHub 接口失败或触发频率限制时。
 */
export async function fetchGithubEntries(query: string, now: Date): Promise<FeedEntry[]> {
  const since = new Date(now.getTime() - maxEntryAgeDays * 86_400_000).toISOString().slice(0, 10)
  const q = encodeURIComponent(`created:>${since} stars:>20 ${query}`.trim())
  const text = await githubRequest(`/search/repositories?q=${q}&sort=stars&order=desc&per_page=20`, 'application/vnd.github+json')
  return text === null ? [] : githubReposToEntries(JSON.parse(text))
}

/**
 * 只保留最近的条目：丢弃发布时间早于 maxEntryAgeDays 天的条目（没有发布时间的保留），最多 maxEntriesPerSource 条。
 * @param entries 原始条目。
 * @param now 参考时间。
 * @returns 过滤后的新数组，保持原顺序。
 */
export function recentEntries(entries: FeedEntry[], now: Date): FeedEntry[] {
  const cutoff = now.getTime() - maxEntryAgeDays * 86_400_000
  return entries.filter((entry) => !entry.publishedAt || Date.parse(entry.publishedAt) >= cutoff).slice(0, maxEntriesPerSource)
}

/**
 * 取回一个信息源的最近内容。
 * @param source 信息源。
 * @param now 参考时间。
 * @returns 经 recentEntries 过滤的条目。
 * @throws Error 读取或解析失败时（由调用方记录到信息源的 lastError）。
 */
export async function collectSource(source: Pick<FeedSource, 'kind' | 'target'>, now: Date): Promise<FeedEntry[]> {
  const url = sourceFeedUrl(source.kind, source.target)
  const entries = source.kind === 'github_trending' ? await fetchGithubTrendingEntries(source.target)
    : url === null ? await fetchGithubEntries(source.target, now) : await fetchFeedEntries(url)
  return recentEntries(entries, now)
}
