import { agentAnalysisSchema, topicSuggestionSchema, contentItemTagSchema } from '@redscope/contracts'
import { z } from 'zod'
import type { ContentItem } from '@redscope/contracts'

const analyzeResponseSchema = z.object({
  summary: agentAnalysisSchema.shape.summary,
  strengths: agentAnalysisSchema.shape.strengths,
  issues: agentAnalysisSchema.shape.issues,
  titleAdvice: agentAnalysisSchema.shape.titleAdvice,
  topicSuggestions: z.array(topicSuggestionSchema).min(1).max(3),
  tags: z.array(contentItemTagSchema).min(1).max(4),
})

export type AnalyzeResult = z.infer<typeof analyzeResponseSchema>

function average(items: ContentItem[], key: 'impressions' | 'views' | 'coverClickRate' | 'followersGained') {
  if (!items.length) return 0
  return items.reduce((sum, item) => sum + item[key], 0) / items.length
}

function buildPrompt(item: ContentItem, importItems: ContentItem[]) {
  const baseline = {
    平均曝光: Math.round(average(importItems, 'impressions')),
    平均观看: Math.round(average(importItems, 'views')),
    平均封面点击率: Number(average(importItems, 'coverClickRate').toFixed(2)),
    平均涨粉: Number(average(importItems, 'followersGained').toFixed(2)),
    样本数: importItems.length,
  }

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

  return `你是小红书数据分析助手，只能依据下面给出的 json 数字做判断。

这篇笔记的数据：
${JSON.stringify(target, null, 2)}

同一批次导入的全部笔记均值（作为对比基准）：
${JSON.stringify(baseline, null, 2)}

要求：
- 只能基于给出的数字下结论，不能编造小红书平台算法或推荐机制
- 不能给"多发优质内容""保持更新频率"这类无法从数据推出的正确废话
- 结论要具体点出这篇笔记哪些指标高于或低于均值、幅度大致如何
- titleAdvice 必须给出针对这篇笔记标题的具体修改建议，不能只是泛泛而谈
- topicSuggestions 给 2-3 条后续可以尝试的选题方向，每条包含 title，可选 angle（切入角度）和 rationale（为什么，需要基于本篇或均值数据）
- tags 给 2-4 个选题类型标签（如「工具推荐」「教程」「测评」「观点」「合集」），不要输出与内容无关的泛标签
- 用中文输出

请输出 json，字段为 summary（一句话总体判断）、strengths（数组）、issues（数组）、titleAdvice（字符串）、topicSuggestions（数组，每项 { title, angle?, rationale? }）、tags（字符串数组）`
}

export async function analyzeContentItem(item: ContentItem, importItems: ContentItem[]): Promise<AnalyzeResult> {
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
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: buildPrompt(item, importItems) }],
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
  return parsed.data
}
