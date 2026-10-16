import type { FeedItem, FeedRun, FeedSource, FeedSourceKind } from '@redscope/contracts'

/** 添加信息源时各类型的填写说明。 */
export const feedSourceGuides: Record<FeedSourceKind, { targetLabel: string; placeholder: string; hint: string; optional: boolean }> = {
  rss: { targetLabel: '订阅链接', placeholder: 'https://example.com/feed.xml', hint: '博客、新闻站、Newsletter 的 RSS 或 Atom 地址。', optional: false },
  reddit: { targetLabel: '子版块', placeholder: 'LocalLLaMA', hint: '采集该版块当天的热门帖子。', optional: false },
  youtube: { targetLabel: '频道 ID', placeholder: 'UCxxxxxxxxxxxxxxxxxxxxxx', hint: 'UC 开头的 24 位 ID：频道页「分享频道」→「复制频道 ID」。', optional: false },
  hackernews: { targetLabel: '最低分数', placeholder: '100', hint: '只采集首页中分数不低于该值的内容，留空为 100。', optional: true },
  github: { targetLabel: '搜索条件', placeholder: 'topic:llm language:typescript', hint: '采集最近 7 天新建、星数最多的仓库；可加 topic: 或 language: 缩小范围，留空为全部。', optional: true },
  github_trending: { targetLabel: '语言与周期', placeholder: 'typescript weekly', hint: '采集 github.com/trending 上榜仓库；可填语言和周期（daily / weekly / monthly），留空为全部语言当日榜。', optional: true },
}

/**
 * 给新信息源生成默认名称。
 * @param kind 信息源类型。
 * @param target 用户填写的目标（可未规范化）。
 * @returns 例如「r/LocalLLaMA」「Hacker News 100+」「GitHub 新项目 · topic:llm」「GitHub Trending · typescript weekly」；RSS 取链接域名，链接无效时返回「RSS」。结果不超过 60 个字符。
 */
export function defaultFeedSourceName(kind: FeedSourceKind, target: string): string {
  const value = target.trim()
  const name = (() => {
    switch (kind) {
      case 'rss': try { return new URL(value).hostname.replace(/^www\./, '') } catch { return 'RSS' }
      case 'reddit': return `r/${value.replace(/^.*\/?r\//, '').replace(/\/$/, '') || 'reddit'}`
      case 'youtube': return 'YouTube 频道'
      case 'hackernews': return `Hacker News ${value || '100'}+`
      case 'github': return value ? `GitHub 新项目 · ${value}` : 'GitHub 新项目'
      case 'github_trending': return value ? `GitHub Trending · ${value}` : 'GitHub Trending'
    }
  })()
  return name.slice(0, 60)
}

/**
 * 用一句话描述一次采集或选题运行的结果。
 * @param run 运行记录，可为 null。
 * @returns 运行中、失败或成功的中文描述；run 为 null 时返回「还没有运行过」。
 */
export function describeFeedRun(run: FeedRun | null): string {
  if (!run) return '还没有运行过'
  if (run.status === 'running') return run.kind === 'collect' ? '正在采集…' : '正在选题…'
  if (run.status === 'failed' && !Object.keys(run.stats).length) return `失败：${run.error ?? '未知错误'}`
  const s = run.stats
  if (run.kind === 'collect') {
    const parts = [`${s.sources ?? 0} 个信息源`, `新增 ${s.inserted ?? 0} 条`]
    if (s.summarized) parts.push(`摘要 ${s.summarized} 条`)
    if (s.autoIgnored) parts.push(`自动忽略 ${s.autoIgnored} 条无关内容`)
    if (s.failedSources) parts.push(`${s.failedSources} 个源失败`)
    return parts.join('，')
  }
  if (!s.candidates) return '没有待选内容，先采集一次'
  return `从 ${s.candidates} 条内容中选出 ${s.topics ?? 0} 个选题${s.duplicates ? `（${s.duplicates} 个与已有选题重名）` : ''}`
}

export type FeedItemFilter = { status: FeedItem['status'] | 'all'; sourceId: string | null }

/**
 * 按状态与信息源筛选内容。
 * @param items 内容列表。
 * @param filter status 为 'all' 时不按状态过滤；sourceId 为 null 时不按信息源过滤。
 * @returns 筛选后的新数组，保持原顺序。
 */
export function filterFeedItems(items: FeedItem[], filter: FeedItemFilter): FeedItem[] {
  return items.filter((item) => (filter.status === 'all' || item.status === filter.status) && (filter.sourceId === null || item.sourceId === filter.sourceId))
}

/**
 * 统计各状态的内容数量。
 * @param items 内容列表。
 * @returns new、picked、ignored 与 all 的数量。
 */
export function countFeedItems(items: FeedItem[]): Record<FeedItem['status'] | 'all', number> {
  const counts = { new: 0, picked: 0, ignored: 0, all: items.length }
  for (const item of items) counts[item.status] += 1
  return counts
}

/**
 * 信息源面板折叠时的一行概要。
 * @param sources 信息源列表。
 * @returns 例如「4 个 · 3 个启用 · 1 个采集失败」；全部启用时省略启用数，只统计启用信息源的失败；没有信息源时提示添加。
 */
export function describeFeedSources(sources: Pick<FeedSource, 'enabled' | 'lastError'>[]): string {
  if (!sources.length) return '还没有信息源，展开添加'
  const enabled = sources.filter((source) => source.enabled)
  const failed = enabled.filter((source) => source.lastError).length
  const parts = [`${sources.length} 个`]
  if (enabled.length !== sources.length) parts.push(`${enabled.length} 个启用`)
  if (failed) parts.push(`${failed} 个采集失败`)
  return parts.join(' · ')
}

export type FeedRelevanceTier = 'high' | 'medium' | 'low'

/**
 * 内容与账号相关度的分档，用于标签配色。
 * @param relevance 0-10 的相关度。
 * @returns 7 分及以上为 high，4-6 为 medium，4 分以下为 low（与默认自动忽略阈值一致）。
 */
export function feedRelevanceTier(relevance: number): FeedRelevanceTier {
  if (relevance >= 7) return 'high'
  if (relevance >= 4) return 'medium'
  return 'low'
}

/** 标签配色的色相（与主题的卡片底色、文字色混合后使用，深浅主题都可读）。 */
export const feedTagHues = ['#2f7de1', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#dc2626', '#65a30d'] as const

/**
 * 为标签选一个稳定的配色序号：同一个标签（忽略大小写和首尾空白）在任何卡片上都是同一个颜色。
 * @param tag 标签文字。
 * @returns 0 到 feedTagHues.length - 1 的整数。
 */
export function feedTagColorIndex(tag: string): number {
  let hash = 0
  for (const char of tag.trim().toLowerCase()) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return hash % feedTagHues.length
}

/**
 * 标签的背景色与文字色（CSS 值），由色相与当前主题的 --card、--foreground 混合得到。
 * @param tag 标签文字。
 * @returns 可直接用作 style 的 backgroundColor 与 color。
 */
export function feedTagStyle(tag: string): { backgroundColor: string; color: string } {
  const hue = feedTagHues[feedTagColorIndex(tag)]
  return {
    backgroundColor: `color-mix(in oklab, ${hue} 14%, var(--card))`,
    color: `color-mix(in oklab, ${hue} 72%, var(--foreground))`,
  }
}
