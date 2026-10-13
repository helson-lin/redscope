import { studioSourceKindLabels, type AccountProfile, type TrackedDraft } from '@redscope/contracts'
import { formatAccountProfileForPrompt, isAccountProfileEmpty } from './account-profile.ts'
import { buildAccountBenchmark, minPeers, type BenchmarkItem } from './content-benchmark.ts'

// 内容生产时要用到的「账号上下文」：画像决定写给谁、用什么语气、不碰什么；
// 账号内已验证的高表现笔记给出标题风格与选题方向的参照。数据只用来定方向，不作为正文事实。

/** 账号上下文里列出的已发布草稿篇数上限。 */
export const maxPublishedReferences = 8

/** 作为标题风格参照的高表现笔记篇数上限。 */
export const maxReferenceTitles = 5

/**
 * 从账号笔记中挑出已验证的高表现笔记：同内容类型中观看排名前 25%，按观看分位、互动率分位降序。
 * @param items 账号最新的笔记列表。
 * @param now 参考时间。
 * @returns 至多 maxReferenceTitles 篇笔记；同类型笔记不足 minPeers+1 篇时无法排名，返回空数组。
 */
export function pickTopPerformers(items: BenchmarkItem[], now: Date): BenchmarkItem[] {
  const ranks = new Map(buildAccountBenchmark(items, now).items.map((item) => [item.id, item]))
  return items
    .filter((item) => (ranks.get(item.id)?.viewsPercentile ?? -1) >= 75)
    .sort((a, b) => {
      const left = ranks.get(a.id)!
      const right = ranks.get(b.id)!
      return right.viewsPercentile! - left.viewsPercentile! || (right.engagementPercentile ?? 0) - (left.engagementPercentile ?? 0)
    })
    .slice(0, maxReferenceTitles)
}

/**
 * 为内容生产（Studio 草稿生成）构建账号上下文文本。
 * @param profile 账号画像，可为 null。
 * @param items 账号最新的笔记列表，可为空。
 * @param now 参考时间，默认当前时间。
 * @param published 可选，已关联到笔记的内容工坊草稿（trackDrafts 的结果），最多列出最近 maxPublishedReferences 篇的表现。
 * @returns 中文多行文本；画像为空、没有可参照的高表现笔记且没有已发布草稿时返回空字符串（调用方据此不注入上下文）。
 */
export function buildStudioAccountContext(profile: AccountProfile | null, items: BenchmarkItem[], now = new Date(), published: TrackedDraft[] = []): string {
  const sections: string[] = []
  if (!isAccountProfileEmpty(profile)) sections.push(`账号画像：\n${formatAccountProfileForPrompt(profile)}`)

  const top = pickTopPerformers(items, now)
  if (top.length) {
    sections.push(`账号内已验证的高表现笔记（同类型观看排名前 25%，仅参考标题风格与选题角度）：\n${top.map((item) => `- 《${item.title}》${item.tags.length ? `（${item.tags.join('/')}）` : ''}`).join('\n')}`)
  }

  const tags = buildAccountBenchmark(items, now).byTag.filter((group) => group.count >= minPeers)
  if (tags.length > 1) {
    const ranked = [...tags].sort((a, b) => b.medianViews - a.medianViews)
    sections.push(`账号内各标签的观看中位数（由高到低）：${ranked.map((group) => `${group.name} ${Math.round(group.medianViews)}`).join('、')}`)
  }

  const tracked = published.filter((draft) => draft.status === 'linked' && draft.note).slice(0, maxPublishedReferences)
  if (tracked.length) {
    const rank = (value: number | null) => value === null ? '同类不足' : `P${value}`
    sections.push(`内容工坊生成并已发布的笔记表现（同类分位，用于判断哪种素材与写法更有效）：\n${tracked.map((draft) => {
      const traits = [studioSourceKindLabels[draft.sourceKind], ...(draft.ownWork ? ['自己的作品'] : []), ...(draft.hasCards ? ['带卡片'] : [])].join(' · ')
      return `- 《${draft.note!.title}》｜${traits}｜发布 ${draft.note!.ageDays} 天｜观看 ${rank(draft.note!.viewsPercentile)}，互动率 ${rank(draft.note!.engagementPercentile)}`
    }).join('\n')}`)
  }
  return sections.join('\n\n')
}
