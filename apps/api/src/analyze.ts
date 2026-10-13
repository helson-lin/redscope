import { agentAnalysisSchema, topicSuggestionSchema, contentItemTagSchema } from '@redscope/contracts'
import { z } from 'zod'
import type { AccountProfile, ContentItem, ContentItemGrowth, NoteDetailSummary } from '@redscope/contracts'
import { constrainPillar, constrainTagsToPillars, formatAccountProfileForPrompt, goalFocusForPrompt } from './account-profile.ts'
import { buildContentBenchmark, formatBenchmarkForPrompt } from './content-benchmark.ts'

const analyzeResponseSchema = z.object({
  summary: agentAnalysisSchema.shape.summary,
  strengths: agentAnalysisSchema.shape.strengths,
  issues: agentAnalysisSchema.shape.issues,
  titleAdvice: agentAnalysisSchema.shape.titleAdvice,
  topicSuggestions: z.array(topicSuggestionSchema).min(1).max(3),
  tags: z.array(contentItemTagSchema).max(4),
})

export type AnalyzeResult = z.infer<typeof analyzeResponseSchema>

export type AnalyzeContext = {
  /** 参考时间，默认当前时间。 */
  now?: Date
  /** 同批次各笔记的发布后第 N 天快照，用于按天数对齐比较。 */
  growth?: ContentItemGrowth[]
  /** 本篇最新的单篇数据明细（完播率、2 秒退出率、粉丝占比等）。 */
  noteDetail?: NoteDetailSummary | null
  /** 账号画像。 */
  profile?: AccountProfile | null
}

const noteDetailLabels: Record<keyof NoteDetailSummary['metrics'], string> = {
  impressions: '曝光',
  views: '观看',
  coverClickRate: '封面点击率(%)',
  averageWatchSeconds: '人均观看时长(秒)',
  completionRate: '完播率(%)',
  exitRate2s: '2 秒退出率(%)',
  followersGained: '涨粉',
  impressionsFanShare: '曝光中粉丝占比(%)',
  viewsFanShare: '观看中粉丝占比(%)',
  coverClickRateFanShare: '封面点击率粉丝占比(%)',
  averageWatchSecondsFanShare: '人均观看时长粉丝占比(%)',
  completionRateFanShare: '完播率粉丝占比(%)',
  exitRate2sFanShare: '2 秒退出率粉丝占比(%)',
}

/**
 * 构建单篇笔记诊断的提示词：账号画像 + 本篇数据 + 服务端预先算好的账号内对比基准 + 单篇明细。
 * @param item 目标笔记。
 * @param importItems 同一批导入的全部笔记。
 * @param context 可选的成长快照、单篇明细、账号画像与参考时间。
 * @returns 发送给模型的完整中文提示词。
 */
export function buildAnalyzePrompt(item: ContentItem, importItems: ContentItem[], context: AnalyzeContext = {}): string {
  const benchmark = buildContentBenchmark(item, importItems, { now: context.now ?? new Date(), growth: context.growth })
  const pillars = context.profile?.contentPillars ?? []

  const target = {
    标题: item.title,
    内容类型: item.contentType,
    发布时间: item.publishedAt,
    曝光: item.impressions,
    观看: item.views,
    封面点击率: item.coverClickRate,
    点赞: item.likes,
    评论: item.comments,
    收藏: item.favorites,
    分享: item.shares,
    涨粉: item.followersGained,
    人均观看时长秒: item.averageWatchSeconds,
    弹幕: item.danmaku,
  }

  const detailEntries = Object.entries(context.noteDetail?.metrics ?? {}) as Array<[keyof NoteDetailSummary['metrics'], number]>
  const detail = detailEntries.length
    ? detailEntries.map(([key, value]) => `- ${noteDetailLabels[key]}：${value}`).join('\n')
    : '暂无单篇数据明细（完播率、2 秒退出率、粉丝占比等无法判断，不要臆测）。'

  const goalFocus = goalFocusForPrompt(context.profile)
  const tagRule = pillars.length
    ? `tags 只能从账号内容支柱中选 1-2 个：${pillars.map((pillar) => `「${pillar}」`).join('')}；都不符合时返回空数组，并在 issues 中指出本篇偏离了内容支柱`
    : 'tags 给 2-4 个选题类型标签（如「工具推荐」「教程」「测评」「观点」「合集」），不要输出与内容无关的泛标签'

  return `你是 RedScope（一款 AI 内容生产工具）的内容诊断助手。诊断这篇小红书笔记的目的是指导下一篇内容的生产，只能依据下面给出的数据做判断。

账号画像：
${formatAccountProfileForPrompt(context.profile)}

这篇笔记的数据：
${JSON.stringify(target, null, 2)}

账号内对比（已由系统算好，直接引用，不要自己重新计算或换算）：
${formatBenchmarkForPrompt(benchmark)}

单篇数据明细：
${detail}

要求：
- 只能基于给出的数据下结论，不能编造小红书平台算法或推荐机制
- 不能给"多发优质内容""保持更新频率"这类无法从数据推出的正确废话
- 结论要具体点出哪些指标高于或低于中位数、处于什么分位；分位在 P40-P60 之间视为正常水平，不要夸大为优势或问题
- 对比口径中带「注意」的限制必须体现在结论里：累计值未对齐时，不要仅凭曝光、观看等数量指标判定好坏，优先看比率指标
${goalFocus ? `- ${goalFocus}\n` : ''}- 账号画像已填写时，判断本篇是否符合定位与目标人群；建议不能违反画像中的禁区与人设
- titleAdvice 必须给出针对这篇笔记标题的具体修改建议，不能只是泛泛而谈
- topicSuggestions 给 2-3 条后续可以尝试的选题方向，需落在账号定位与内容支柱内（若已填写），每条包含 title，可选 angle（切入角度）和 rationale（为什么，需要基于本篇或对比数据）${pillars.length ? '，以及 pillar（所属内容支柱，只能是上面列出的支柱之一）' : ''}
- ${tagRule}
- 用中文输出

请输出 json，字段为 summary（一句话总体判断）、strengths（数组）、issues（数组）、titleAdvice（字符串）、topicSuggestions（数组，每项 { title, angle?, rationale?${pillars.length ? ', pillar?' : ''} }）、tags（字符串数组）`
}

/**
 * 调用 DeepSeek 对单篇笔记做 AI 诊断。
 * @param item 目标笔记。
 * @param importItems 同一批导入的全部笔记，用作账号内对比组。
 * @param context 可选的成长快照、单篇明细、账号画像与参考时间，见 AnalyzeContext。
 * @returns 结构化诊断结果；tags 与每条选题的 pillar 都约束在账号内容支柱内（tags 可能为空，不属于任何支柱的 pillar 会被去掉）。
 * @throws Error 未配置 DEEPSEEK_API_KEY、请求超时（45 秒）或失败、返回非 JSON 或格式不符时。
 */
export async function analyzeContentItem(item: ContentItem, importItems: ContentItem[], context: AnalyzeContext = {}): Promise<AnalyzeResult> {
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) throw new Error('未配置 DEEPSEEK_API_KEY')

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 45_000)

  let response: Response
  try {
    response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: buildAnalyzePrompt(item, importItems, context) }],
      }),
      signal: controller.signal,
    })
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') throw new Error('DeepSeek 请求超时')
    throw new Error(`DeepSeek 请求失败：${cause instanceof Error ? cause.message : String(cause)}`)
  } finally {
    clearTimeout(timeout)
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`DeepSeek 接口返回错误（${response.status}）：${body.slice(0, 500)}`)
  }

  const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> }
  const content = payload.choices?.[0]?.message?.content
  if (!content) throw new Error('DeepSeek 返回内容为空')

  let decoded: unknown
  try {
    decoded = JSON.parse(content)
  } catch {
    throw new Error('DeepSeek 返回内容不是有效的 JSON')
  }

  const parsed = analyzeResponseSchema.safeParse(decoded)
  if (!parsed.success) throw new Error(`DeepSeek 返回内容格式不符合预期：${parsed.error.message}`)
  const pillars = context.profile?.contentPillars ?? []
  return {
    ...parsed.data,
    tags: constrainTagsToPillars(parsed.data.tags, pillars),
    topicSuggestions: parsed.data.topicSuggestions.map(({ pillar, ...suggestion }) => {
      const kept = constrainPillar(pillar, pillars)
      return kept ? { ...suggestion, pillar: kept } : suggestion
    }),
  }
}
