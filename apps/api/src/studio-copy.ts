import { studioDraftCopySchema, type StudioCopy } from '@redscope/contracts'

function textBlock(value: unknown): unknown {
  return Array.isArray(value) && value.every((part) => typeof part === 'string') ? value.join('\n') : value
}

function normalizeCopy(value: Record<string, unknown>) {
  return {
    ...value,
    summary: textBlock(value.summary),
    body: textBlock(value.body),
    tags: Array.isArray(value.tags) ? [...new Set(value.tags.map((tag) => typeof tag === 'string' ? tag.trim().replace(/^[#＃]+\s*/, '') : tag))] : value.tags,
    imageAnalysis: Array.isArray(value.imageAnalysis) ? value.imageAnalysis.map((entry) => {
      if (typeof entry === 'string') return entry
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const item = entry as Record<string, unknown>
        return textBlock(item.description ?? item.analysis)
      }
      return entry
    }) : value.imageAnalysis,
  }
}

/**
 * Normalize common model formatting and validate the editable draft without losing content.
 * @param value Decoded AI JSON. Lists of text are joined; leading topic hashes and
 * duplicate topics are removed. Legacy generated cards are ignored.
 * @param imageCount Number of original photos actually supplied to the vision model (0–4).
 * @returns Complete copy, including overlong publication fields for user review.
 * @throws Error for unreadable/unconfirmed photos, wrong image grouping, missing fields,
 * unsafe sizes or malformed types. Errors name the exact affected fields. No I/O or AI calls.
 */
export function parseGeneratedStudioCopy(value: unknown, imageCount: number): StudioCopy {
  if (!Number.isInteger(imageCount) || imageCount < 0 || imageCount > 4) throw new Error('原图数量无效')
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('模型返回的草稿格式错误：需要 JSON 对象。')
  const decoded = value as Record<string, unknown>
  if (imageCount && decoded.imageStatus === 'unreadable') throw new Error('视觉模型无法读取或辨认原图，请更换清晰、可访问的原图后重试。本次没有生成草稿。')
  if (imageCount && decoded.imageStatus !== 'analyzed') throw new Error('模型未确认读取原图，请检查视觉模型配置后重试。')
  const normalized = normalizeCopy(decoded)
  if (!imageCount) normalized.imageAnalysis = []
  if (imageCount === 1 && Array.isArray(normalized.imageAnalysis) && normalized.imageAnalysis.length > 1 && normalized.imageAnalysis.every((item) => typeof item === 'string')) {
    normalized.imageAnalysis = [normalized.imageAnalysis.join('\n')]
  }
  const parsed = studioDraftCopySchema.safeParse(normalized)
  if (!parsed.success) {
    const labels: Record<string, string> = { summary: '素材总结', imageAnalysis: '图片分析', title: '标题', body: '正文', tags: '话题', cards: '卡片', heading: '标题' }
    const issues = parsed.error.issues.slice(0, 4).map((issue) => {
      const path = issue.path.map((part) => typeof part === 'number' ? `第 ${part + 1} 项` : labels[String(part)] ?? String(part)).join(' / ') || '草稿'
      const reason = issue.code === 'invalid_type' ? '缺少字段或类型不正确' : issue.code === 'too_big' ? '超过草稿安全长度或数量限制' : issue.code === 'too_small' ? '内容为空或数量不足' : '格式不正确'
      return `${path}：${reason}`
    })
    throw new Error(`模型返回的草稿格式错误：${issues.join('；')}。`)
  }
  if (imageCount && parsed.data.imageAnalysis.length !== imageCount) throw new Error(`模型未完成全部原图分析：需要 ${imageCount} 张图的观察，实际返回 ${parsed.data.imageAnalysis.length} 项。`)
  return parsed.data
}
