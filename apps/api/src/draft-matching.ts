// 按标题把内容工坊导出的草稿和已发布的笔记对上。纯函数，不做 I/O。

/** 标题相似度达到这个值才作为「待确认」的候选。 */
export const similarThreshold = 0.6
/** 笔记发布时间允许早于草稿导出时间的容差（先发布、后导出发布包的情况）。 */
export const publishToleranceMs = 24 * 60 * 60 * 1000

/**
 * 规范化标题用于比较：去掉空白、标点、符号和 emoji，英文统一小写。
 * @param title 原始标题。
 * @returns 只保留字母、数字与汉字等文字字符的字符串。
 */
export function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

function bigrams(value: string) {
  const chars = [...value]
  if (chars.length < 2) return chars
  return chars.slice(0, -1).map((char, index) => char + chars[index + 1])
}

/**
 * 计算两个标题的相似度（规范化后按相邻两字计算 Dice 系数）。
 * @param a 标题 A。
 * @param b 标题 B。
 * @returns 0-1，规范化后完全一致为 1；任一方规范化后为空时为 0。
 */
export function titleSimilarity(a: string, b: string): number {
  const left = normalizeTitle(a)
  const right = normalizeTitle(b)
  if (!left || !right) return 0
  if (left === right) return 1
  const pool = new Map<string, number>()
  for (const gram of bigrams(left)) pool.set(gram, (pool.get(gram) ?? 0) + 1)
  const rightGrams = bigrams(right)
  let overlap = 0
  for (const gram of rightGrams) {
    const count = pool.get(gram) ?? 0
    if (count) { overlap += 1; pool.set(gram, count - 1) }
  }
  return (2 * overlap) / (bigrams(left).length + rightGrams.length)
}

export type MatchableDraft = { id: string; title: string; exportedAt: string; rejectedItemIds?: string[] }
export type MatchableNote = { id: string; title: string; publishedAt: string }
export type DraftMatch = { draftId: string; sourceItemId: string; method: 'exact' | 'similar'; score: number }

/**
 * 为待关联的草稿寻找对应笔记：只考虑发布时间不早于导出时间减去 publishToleranceMs 的笔记，
 * 标题规范化后一致为 exact，相似度不低于 similarThreshold 为 similar；按分数从高到低一对一分配。
 * @param drafts 待关联的草稿（已关联的不应传入）；rejectedItemIds 中的笔记不会再匹配给该草稿。
 * @param notes 候选笔记。
 * @param takenNoteIds 已被其他草稿关联的笔记 ID，不会再分配。
 * @returns 匹配结果，每篇草稿、每篇笔记至多出现一次；分数相同时优先发布时间更接近导出时间的笔记。
 */
export function matchDraftsToNotes(drafts: MatchableDraft[], notes: MatchableNote[], takenNoteIds: Set<string> = new Set()): DraftMatch[] {
  const candidates: Array<DraftMatch & { gap: number }> = []
  for (const draft of drafts) {
    const exportedAt = new Date(draft.exportedAt).getTime()
    for (const note of notes) {
      if (takenNoteIds.has(note.id) || draft.rejectedItemIds?.includes(note.id)) continue
      const publishedAt = new Date(note.publishedAt).getTime()
      if (publishedAt < exportedAt - publishToleranceMs) continue
      const score = titleSimilarity(draft.title, note.title)
      if (score < similarThreshold) continue
      candidates.push({ draftId: draft.id, sourceItemId: note.id, method: score === 1 ? 'exact' : 'similar', score, gap: Math.abs(publishedAt - exportedAt) })
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.gap - b.gap)
  const usedDrafts = new Set<string>()
  const usedNotes = new Set<string>()
  const matches: DraftMatch[] = []
  for (const { gap: _gap, ...candidate } of candidates) {
    if (usedDrafts.has(candidate.draftId) || usedNotes.has(candidate.sourceItemId)) continue
    usedDrafts.add(candidate.draftId)
    usedNotes.add(candidate.sourceItemId)
    matches.push(candidate)
  }
  return matches
}
