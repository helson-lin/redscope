import { topicStatusSchema, type Topic, type TopicStatus } from '@redscope/contracts'

/** 选题库默认展示的「进行中」状态。 */
export const activeTopicStatuses: TopicStatus[] = ['idea', 'planned', 'drafting']

export type TopicFilter = { status: TopicStatus | 'active' | 'all'; pillar: string | null }

/**
 * 按状态与内容支柱筛选选题。
 * @param topics 选题列表。
 * @param filter status 为 'active' 时只保留想法/已排期/创作中，'all' 不过滤；pillar 为空字符串 '' 时只保留未归类的选题，null 不过滤。
 * @returns 筛选后的新数组，保持原顺序。
 */
export function filterTopics(topics: Topic[], filter: TopicFilter): Topic[] {
  return topics.filter((topic) => {
    if (filter.status === 'active' && !activeTopicStatuses.includes(topic.status)) return false
    if (filter.status !== 'active' && filter.status !== 'all' && topic.status !== filter.status) return false
    if (filter.pillar === '') return topic.pillar === null
    return filter.pillar === null || topic.pillar === filter.pillar
  })
}

export type TopicScoreTier = 'high' | 'medium' | 'low'

/**
 * 选题池 AI 评分的分档，用于标签配色。
 * @param score 0-100 的评分。
 * @returns 75 分及以上为 high，60-74 为 medium，60 以下为 low。
 */
export function topicScoreTier(score: number): TopicScoreTier {
  if (score >= 75) return 'high'
  if (score >= 60) return 'medium'
  return 'low'
}

/** 内容工坊「创作方向」输入框的长度上限。 */
export const studioDirectionMaxLength = 500

/** 内容工坊素材正文（选题说明）的长度上限。 */
export const studioTextMaxLength = 12000

/**
 * 把选题转成内容工坊「选题」素材的说明文本。
 * @param topic 选题。
 * @returns 第一行为「选题：标题」，之后依次是已填写的内容支柱、切入角度、为什么值得做、备注和参考来源（选题池的原文链接）；不超过 studioTextMaxLength。
 */
export function topicStudioBrief(topic: Pick<Topic, 'title' | 'angle' | 'pillar' | 'rationale' | 'note'> & { sourceLinks?: Topic['sourceLinks'] }): string {
  const lines = [`选题：${topic.title}`]
  if (topic.pillar) lines.push(`内容支柱：${topic.pillar}`)
  if (topic.angle) lines.push(`切入角度：${topic.angle}`)
  if (topic.rationale) lines.push(`为什么值得做：${topic.rationale}`)
  if (topic.note) lines.push(`备注：${topic.note}`)
  if (topic.sourceLinks?.length) lines.push('参考来源：', ...topic.sourceLinks.map((link) => `- ${link.title} ${link.url}`))
  return lines.join('\n').slice(0, studioTextMaxLength)
}

/**
 * 把选题转成内容工坊的「创作方向」文本。
 * @param topic 选题。
 * @returns 包含选题、支柱、切入角度的文本，超过 studioDirectionMaxLength 时截断。
 */
export function topicStudioDirection(topic: Pick<Topic, 'title' | 'angle' | 'pillar'>): string {
  const lines = [`选题：${topic.title}`]
  if (topic.pillar) lines.push(`内容支柱：${topic.pillar}`)
  if (topic.angle) lines.push(`切入角度：${topic.angle}`)
  return lines.join('\n').slice(0, studioDirectionMaxLength)
}
