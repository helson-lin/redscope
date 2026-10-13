import { accountGoalLabels, type AccountProfile } from '@redscope/contracts'

/**
 * 判断账号画像是否一项都没填。
 * @param profile 账号画像，可为 null（读取失败时）。
 * @returns 全部字段为空或 profile 为 null 时返回 true。
 */
export function isAccountProfileEmpty(profile: AccountProfile | null | undefined): boolean {
  if (!profile) return true
  return !profile.positioning && !profile.audience && !profile.goal && !profile.stage && !profile.contentPillars.length
    && !profile.persona && !profile.avoid && !profile.benchmarkAccounts
}

/**
 * 把账号画像渲染成给模型看的中文段落，只输出已填写的字段。
 * @param profile 账号画像，可为 null。
 * @returns 多行文本；画像为空时返回提示模型「不要臆测账号定位」的说明。
 */
export function formatAccountProfileForPrompt(profile: AccountProfile | null | undefined): string {
  if (!profile || isAccountProfileEmpty(profile)) return '运营尚未填写账号画像：不要臆测账号定位、人群或目标；需要这些信息才能下结论时，提醒用户到设置页补充账号画像。'
  const lines: string[] = []
  if (profile.positioning) lines.push(`- 定位/赛道：${profile.positioning}`)
  if (profile.audience) lines.push(`- 目标人群：${profile.audience}`)
  if (profile.goal) lines.push(`- 当前首要目标：${accountGoalLabels[profile.goal]}`)
  if (profile.stage) lines.push(`- 账号阶段：${profile.stage}`)
  if (profile.contentPillars.length) lines.push(`- 内容支柱：${profile.contentPillars.join('、')}`)
  if (profile.persona) lines.push(`- 人设与语气：${profile.persona}`)
  if (profile.avoid) lines.push(`- 禁区（不做的内容/表达）：${profile.avoid}`)
  if (profile.benchmarkAccounts) lines.push(`- 对标账号：${profile.benchmarkAccounts}`)
  return lines.join('\n')
}

/**
 * 按账号目标给出诊断时应优先看的指标，帮助模型判断「好不好」的标准。
 * @param profile 账号画像，可为 null。
 * @returns 一句中文说明；未设置目标时返回空字符串。
 */
export function goalFocusForPrompt(profile: AccountProfile | null | undefined): string {
  switch (profile?.goal) {
    case 'followers': return '账号目标是涨粉：优先看涨粉数与千次观看涨粉，其次是观看。'
    case 'engagement': return '账号目标是互动与种草：优先看互动率、收藏与评论，其次是观看。'
    case 'conversion': return '账号目标是引流转化：优先看评论（咨询意向）、收藏与分享，其次是涨粉。'
    case 'brand': return '账号目标是品牌曝光：优先看曝光、观看与封面点击率。'
    default: return ''
  }
}

/**
 * 把模型输出的标签约束到内容支柱。
 * @param tags 模型输出的标签。
 * @param pillars 账号画像的内容支柱；为空时不做约束。
 * @returns 去重后的标签：有支柱时只保留属于支柱的标签；若全部不匹配，返回空数组（宁可不打标签，也不引入体系外的标签）。
 */
export function constrainTagsToPillars(tags: string[], pillars: string[]): string[] {
  const unique = [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))]
  if (!pillars.length) return unique
  const allowed = new Set(pillars)
  return unique.filter((tag) => allowed.has(tag))
}

/**
 * 把单个支柱值约束到账号内容支柱。
 * @param value 模型或用户给出的支柱，可缺省。
 * @param pillars 账号画像的内容支柱。
 * @returns 属于内容支柱时返回去掉首尾空白的值，否则返回 undefined。
 */
export function constrainPillar(value: string | null | undefined, pillars: string[]): string | undefined {
  const trimmed = value?.trim()
  return trimmed && pillars.includes(trimmed) ? trimmed : undefined
}
