import { contentGrowthWindows, type ContentGrowthWindow, type ContentItem, type ContentItemGrowth } from '@redscope/contracts'

// 给 AI 用的对比基准全部在服务端算好：模型只负责解释，不负责排序和算术。
// 用中位数 + 分位数代替算术平均（一篇爆款就能把均值拉高），按内容类型分组，
// 有成长快照时按「发布后第 N 天」对齐比较，避免新笔记和老笔记直接比累计值。

export const benchmarkMetrics = [
  'impressions', 'views', 'coverClickRate', 'likes', 'comments', 'favorites', 'shares',
  'followersGained', 'averageWatchSeconds', 'engagementRate', 'followRate',
] as const

export type BenchmarkMetric = (typeof benchmarkMetrics)[number]
export type MetricValues = Partial<Record<BenchmarkMetric, number>>

export type MetricComparison = {
  value: number
  median: number
  p25: number
  p75: number
  /** 同组笔记中低于本篇的比例（0-100，相等计一半）。 */
  percentile: number
  /** 本篇 / 中位数；中位数为 0 时为 null。 */
  ratioToMedian: number | null
}

/** 计算基准所需的笔记字段（ContentItem 与对话请求里的精简笔记都满足）。 */
export type BenchmarkItem = Pick<ContentItem, 'id' | 'title' | 'publishedAt' | 'contentType' | 'impressions' | 'views' | 'coverClickRate'
  | 'likes' | 'comments' | 'favorites' | 'shares' | 'followersGained' | 'averageWatchSeconds' | 'tags'>

export type ContentBenchmark = {
  basis: 'age-aligned' | 'cumulative'
  windowDays: ContentGrowthWindow | null
  ageDays: number
  peerScope: 'same-type' | 'all'
  peerCount: number
  metrics: Partial<Record<BenchmarkMetric, MetricComparison>>
  caveats: string[]
}

/** 至少要有这么多同组笔记，分位数才有意义。 */
export const minPeers = 3
/** 发布不足这么多天的笔记，累计数据普遍还没稳定。 */
export const immatureDays = 7

const day = 24 * 60 * 60 * 1000

export const metricLabels: Record<BenchmarkMetric, string> = {
  impressions: '曝光',
  views: '观看',
  coverClickRate: '封面点击率(%)',
  likes: '点赞',
  comments: '评论',
  favorites: '收藏',
  shares: '分享',
  followersGained: '涨粉',
  averageWatchSeconds: '人均观看时长(秒)',
  engagementRate: '互动率(%)',
  followRate: '千次观看涨粉',
}

const volumeMetrics = new Set<BenchmarkMetric>(['impressions', 'views', 'likes', 'comments', 'favorites', 'shares', 'followersGained'])

/**
 * 计算中位数。
 * @param values 任意顺序的数值，不会被修改。
 * @returns 中位数；空数组返回 null。
 */
export function median(values: number[]): number | null {
  return quantile(values, 0.5)
}

/**
 * 线性插值分位数（与 Excel PERCENTILE.INC 一致）。
 * @param values 任意顺序的数值，不会被修改。
 * @param q 分位点，0-1。
 * @returns 分位数；空数组返回 null。
 * @throws RangeError q 不在 0-1 之间时。
 */
export function quantile(values: number[], q: number): number | null {
  if (q < 0 || q > 1) throw new RangeError('分位点必须在 0-1 之间')
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const position = (sorted.length - 1) * q
  const lower = Math.floor(position)
  const upper = Math.ceil(position)
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower)
}

/**
 * 计算 value 在 values 中的百分位排名：低于它的占比，相等的计一半。
 * @param value 待排名的值。
 * @param values 对比组。
 * @returns 0-100 的整数；对比组为空时返回 null。
 */
export function percentileRank(value: number, values: number[]): number | null {
  if (!values.length) return null
  let below = 0
  let equal = 0
  for (const other of values) {
    if (other < value) below += 1
    else if (other === value) equal += 1
  }
  return Math.round(((below + equal / 2) / values.length) * 100)
}

/**
 * 从原始指标派生比率指标：互动率 =（点赞+评论+收藏+分享）/ 观看 × 100，千次观看涨粉 = 涨粉 / 观看 × 1000。
 * @param values 原始指标，缺失的字段保持缺失。
 * @returns 新对象，包含原始指标和可计算出的比率；观看为 0 或缺失时不输出比率。
 */
export function withDerivedRates(values: MetricValues): MetricValues {
  const result: MetricValues = { ...values }
  const views = values.views
  if (!views || views <= 0) return result
  const { likes, comments, favorites, shares, followersGained } = values
  if ([likes, comments, favorites, shares].every((part) => part !== undefined)) {
    result.engagementRate = ((likes! + comments! + favorites! + shares!) / views) * 100
  }
  if (followersGained !== undefined) result.followRate = (followersGained / views) * 1000
  return result
}

/**
 * 逐指标把目标与对比组比较。
 * @param target 目标笔记的指标。
 * @param peers 对比组各笔记的指标（不应包含目标本身）。
 * @returns 每个指标的中位数、P25/P75、百分位与倍数；目标缺该指标或对比组有效值少于 minPeers 时省略该指标。
 */
export function compareToPeers(target: MetricValues, peers: MetricValues[]): Partial<Record<BenchmarkMetric, MetricComparison>> {
  const result: Partial<Record<BenchmarkMetric, MetricComparison>> = {}
  for (const metric of benchmarkMetrics) {
    const value = target[metric]
    if (value === undefined) continue
    const values = peers.map((peer) => peer[metric]).filter((item): item is number => item !== undefined)
    if (values.length < minPeers) continue
    const mid = median(values)!
    result[metric] = {
      value,
      median: mid,
      p25: quantile(values, 0.25)!,
      p75: quantile(values, 0.75)!,
      percentile: percentileRank(value, values)!,
      ratioToMedian: mid === 0 ? null : value / mid,
    }
  }
  return result
}

/**
 * 计算笔记发布至今的天数。
 * @param publishedAt ISO 时间。
 * @param now 参考时间。
 * @returns 向下取整的天数，不小于 0。
 */
export function ageInDays(publishedAt: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(publishedAt).getTime()) / day))
}

function itemValues(item: BenchmarkItem): MetricValues {
  return withDerivedRates({
    impressions: item.impressions,
    views: item.views,
    coverClickRate: item.coverClickRate,
    likes: item.likes,
    comments: item.comments,
    favorites: item.favorites,
    shares: item.shares,
    followersGained: item.followersGained,
    ...(item.averageWatchSeconds > 0 ? { averageWatchSeconds: item.averageWatchSeconds } : {}),
  })
}

function milestoneValues(growth: ContentItemGrowth | undefined, window: ContentGrowthWindow) {
  const milestone = growth?.milestones[window]
  return milestone?.status === 'ok' ? milestone : null
}

/**
 * 为单篇笔记构建对比基准。
 * 对比组优先取同内容类型的其他笔记（不足 minPeers 篇时退回全部笔记）；
 * 提供 growth 时，取目标与至少 minPeers 篇对比笔记都有数据的最长窗口（30/14/7 天）按天数对齐比较，
 * 否则退回比较当前累计值，并在 caveats 中说明偏差风险。
 * @param target 目标笔记。
 * @param items 同一批导入的全部笔记（可包含目标本身，会被排除）。
 * @param options.now 参考时间，用于计算发布天数。
 * @param options.growth 可选，各笔记的发布后第 N 天快照（getImportContentGrowth 的结果）。
 * @returns 对比基准；对比组不足时 metrics 为空，caveats 会说明原因。
 */
export function buildContentBenchmark(
  target: BenchmarkItem,
  items: BenchmarkItem[],
  options: { now: Date; growth?: ContentItemGrowth[] },
): ContentBenchmark {
  const others = items.filter((item) => item.id !== target.id)
  const sameType = others.filter((item) => item.contentType === target.contentType)
  const peerScope = sameType.length >= minPeers ? 'same-type' : 'all'
  const peers = peerScope === 'same-type' ? sameType : others
  const ageDays = ageInDays(target.publishedAt, options.now)
  const caveats: string[] = []
  if (peerScope === 'all' && others.length) caveats.push(`同为「${target.contentType}」的其他笔记不足 ${minPeers} 篇，对比组混合了不同内容类型。`)

  const growthById = new Map((options.growth ?? []).map((growth) => [growth.id, growth]))
  for (const window of [...contentGrowthWindows].sort((a, b) => b - a)) {
    const targetMilestone = milestoneValues(growthById.get(target.id), window)
    if (!targetMilestone) continue
    const peerMilestones = peers.map((peer) => milestoneValues(growthById.get(peer.id), window)).filter((item) => item !== null)
    if (peerMilestones.length < minPeers) continue
    if (targetMilestone.estimated || peerMilestones.some((item) => item.estimated)) caveats.push('部分第 N 天数据由前后两次快照线性插值估算。')
    return {
      basis: 'age-aligned',
      windowDays: window,
      ageDays,
      peerScope,
      peerCount: peerMilestones.length,
      metrics: compareToPeers(withDerivedRates(targetMilestone.values), peerMilestones.map((item) => withDerivedRates(item.values))),
      caveats,
    }
  }

  if (peers.length < minPeers) caveats.push(`可对比的其他笔记不足 ${minPeers} 篇，无法给出可靠的账号内对比。`)
  else caveats.push('没有足够的「发布后第 N 天」快照，比较的是当前累计值：曝光、观看、点赞等数量指标会偏向发布更久的笔记，比率指标（点击率、互动率、千次观看涨粉）更可比。')
  if (ageDays < immatureDays) caveats.push(`本篇发布仅 ${ageDays} 天，数量指标仍在增长，偏低不代表表现差。`)
  return {
    basis: 'cumulative',
    windowDays: null,
    ageDays,
    peerScope,
    peerCount: peers.length,
    metrics: compareToPeers(itemValues(target), peers.map(itemValues)),
    caveats,
  }
}

function round(value: number) {
  if (Math.abs(value) >= 100) return Math.round(value)
  return Number(value.toFixed(2))
}

/**
 * 把对比基准渲染成给模型看的中文文本，每个指标一行，数字均已算好。
 * @param benchmark buildContentBenchmark 的结果。
 * @returns 多行文本；没有可比指标时返回说明文字。
 */
export function formatBenchmarkForPrompt(benchmark: ContentBenchmark): string {
  const scope = benchmark.peerScope === 'same-type' ? '同内容类型' : '全部类型'
  const basis = benchmark.basis === 'age-aligned'
    ? `按发布后第 ${benchmark.windowDays} 天的数据对齐比较`
    : '比较当前累计值（未按发布天数对齐）'
  const lines = [`对比口径：${basis}；对比组为${scope}的其他 ${benchmark.peerCount} 篇笔记；本篇已发布 ${benchmark.ageDays} 天。`]
  const entries = Object.entries(benchmark.metrics) as Array<[BenchmarkMetric, MetricComparison]>
  if (!entries.length) lines.push('无可用的账号内对比数据。')
  for (const [metric, item] of entries) {
    const ratio = item.ratioToMedian === null ? '' : `，为中位数的 ${item.ratioToMedian.toFixed(2)} 倍`
    const caution = benchmark.basis === 'cumulative' && volumeMetrics.has(metric) ? '（累计值，受发布天数影响）' : ''
    lines.push(`- ${metricLabels[metric]}：本篇 ${round(item.value)}，中位数 ${round(item.median)}（P25 ${round(item.p25)} / P75 ${round(item.p75)}），高于 ${item.percentile}% 的对比笔记${ratio}${caution}`)
  }
  for (const caveat of benchmark.caveats) lines.push(`注意：${caveat}`)
  return lines.join('\n')
}

export type GroupSummary = {
  name: string
  count: number
  medianViews: number
  medianCoverClickRate: number
  medianEngagementRate: number | null
  medianFollowRate: number | null
}

export type AccountBenchmark = {
  byContentType: GroupSummary[]
  byTag: GroupSummary[]
  items: Array<{
    id: string
    ageDays: number
    viewsPercentile: number | null
    engagementRate: number | null
    engagementPercentile: number | null
  }>
}

function summarize(name: string, items: BenchmarkItem[]): GroupSummary {
  const values = items.map((item) => withDerivedRates(item))
  const pick = (metric: BenchmarkMetric) => median(values.map((value) => value[metric]).filter((item): item is number => item !== undefined))
  return {
    name,
    count: items.length,
    medianViews: pick('views') ?? 0,
    medianCoverClickRate: pick('coverClickRate') ?? 0,
    medianEngagementRate: pick('engagementRate'),
    medianFollowRate: pick('followRate'),
  }
}

function groupBy<T>(items: T[], keys: (item: T) => string[]) {
  const groups = new Map<string, T[]>()
  for (const item of items) for (const key of keys(item)) groups.set(key, [...(groups.get(key) ?? []), item])
  return groups
}

/**
 * 为对话助手构建账号级基准：按内容类型、按标签分组的中位数，以及每篇笔记在同类型中的观看/互动率排名。
 * @param items 账号内容列表。
 * @param now 参考时间，用于计算发布天数。
 * @returns 分组摘要与逐篇排名；标签分组只保留至少 2 篇的标签，按篇数降序。
 */
export function buildAccountBenchmark(items: BenchmarkItem[], now: Date): AccountBenchmark {
  const byType = groupBy(items, (item) => [item.contentType])
  const byTag = groupBy(items, (item) => item.tags)
  return {
    byContentType: [...byType].map(([name, group]) => summarize(name, group)),
    byTag: [...byTag].filter(([, group]) => group.length >= 2).map(([name, group]) => summarize(name, group)).sort((a, b) => b.count - a.count),
    items: items.map((item) => {
      const peers = (byType.get(item.contentType) ?? []).filter((peer) => peer.id !== item.id)
      const enough = peers.length >= minPeers
      const engagementRate = withDerivedRates(item).engagementRate ?? null
      const peerRates = peers.map((peer) => withDerivedRates(peer).engagementRate).filter((rate): rate is number => rate !== undefined)
      return {
        id: item.id,
        ageDays: ageInDays(item.publishedAt, now),
        viewsPercentile: enough ? percentileRank(item.views, peers.map((peer) => peer.views)) : null,
        engagementRate,
        engagementPercentile: engagementRate !== null && peerRates.length >= minPeers ? percentileRank(engagementRate, peerRates) : null,
      }
    }),
  }
}

/**
 * 把账号级基准和内容列表渲染成紧凑的中文文本，替代把原始 JSON 直接塞给模型。
 * @param items 账号内容列表。
 * @param benchmark buildAccountBenchmark 的结果。
 * @returns 多行文本：分组中位数表 + 每篇一行（含发布天数和同类排名）。
 */
export function formatAccountBenchmarkForPrompt(items: BenchmarkItem[], benchmark: AccountBenchmark): string {
  const group = (summary: GroupSummary) => `- ${summary.name}（${summary.count} 篇）：观看中位数 ${round(summary.medianViews)}，点击率中位数 ${round(summary.medianCoverClickRate)}%`
    + `${summary.medianEngagementRate === null ? '' : `，互动率中位数 ${round(summary.medianEngagementRate)}%`}`
    + `${summary.medianFollowRate === null ? '' : `，千次观看涨粉中位数 ${round(summary.medianFollowRate)}`}`
  const ranks = new Map(benchmark.items.map((item) => [item.id, item]))
  const lines = ['按内容类型的中位表现：', ...benchmark.byContentType.map(group)]
  if (benchmark.byTag.length) lines.push('按标签的中位表现（仅含 ≥2 篇的标签）：', ...benchmark.byTag.map(group))
  lines.push('逐篇数据（同类排名 = 在同内容类型中高于百分之多少的笔记；数量指标为累计值，发布越久越高）：')
  for (const item of items) {
    const rank = ranks.get(item.id)
    const parts = [
      `[${item.id}] ${item.title}`,
      item.contentType,
      `发布 ${rank?.ageDays ?? '?'} 天`,
      `曝光 ${item.impressions}`,
      `观看 ${item.views}${rank?.viewsPercentile == null ? '' : `（同类 P${rank.viewsPercentile}）`}`,
      `点击率 ${item.coverClickRate}%`,
      `互动率 ${rank?.engagementRate == null ? '-' : `${round(rank.engagementRate)}%`}${rank?.engagementPercentile == null ? '' : `（同类 P${rank.engagementPercentile}）`}`,
      `赞 ${item.likes} 评 ${item.comments} 藏 ${item.favorites} 转 ${item.shares}`,
      `涨粉 ${item.followersGained}`,
      ...(item.averageWatchSeconds > 0 ? [`人均观看 ${item.averageWatchSeconds}s`] : []),
      ...(item.tags.length ? [`标签 ${item.tags.join('/')}`] : []),
    ]
    lines.push(`- ${parts.join(' | ')}`)
  }
  return lines.join('\n')
}
