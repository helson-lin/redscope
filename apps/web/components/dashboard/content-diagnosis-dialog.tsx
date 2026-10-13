import { useEffect, useState } from 'react'
import { Check, Lightbulb, RotateCcw, X } from 'lucide-react'
import type { TopicSuggestion } from '@redscope/contracts'
import { BottomSheet } from '@/components/motion/bottom-sheet'
import { MorphingModal } from '@/components/motion/morphing-modal'
import { Loader } from '@/components/motion/loader'
import type { ContentItem } from '@/lib/xhs-import'
import { createTopic } from '@/lib/import-api'

type SaveState = { status: 'saving' } | { status: 'saved'; existed: boolean } | { status: 'failed'; message: string }

/**
 * 把一条诊断选题建议加入选题库，记录来源笔记。
 * @param item 被诊断的笔记。
 * @param suggestion AI 给出的选题建议。
 * @returns 是否新建（false 表示选题库里已有同名选题）。
 * @throws Error 请求失败时（例如建议里的内容支柱已被从账号画像中删除）。
 */
export async function saveSuggestionAsTopic(item: Pick<ContentItem, 'id' | 'title'>, suggestion: TopicSuggestion) {
  const { created } = await createTopic({
    title: suggestion.title.slice(0, 100),
    angle: suggestion.angle ?? '',
    rationale: suggestion.rationale ?? '',
    pillar: suggestion.pillar ?? null,
    source: 'diagnosis',
    sourceItemId: item.id,
    sourceItemTitle: item.title,
  })
  return created
}

export function ContentDiagnosisDialog({ item, onClose, onRetry, retrying }: {
  item: ContentItem
  onClose: () => void
  onRetry: () => void
  retrying: boolean
}) {
  const [isMobile, setIsMobile] = useState(false)
  const [saves, setSaves] = useState<Record<number, SaveState>>({})

  async function save(index: number, suggestion: TopicSuggestion) {
    setSaves((current) => ({ ...current, [index]: { status: 'saving' } }))
    try {
      const created = await saveSuggestionAsTopic(item, suggestion)
      setSaves((current) => ({ ...current, [index]: { status: 'saved', existed: !created } }))
    } catch (cause) {
      setSaves((current) => ({ ...current, [index]: { status: 'failed', message: cause instanceof Error ? cause.message : '加入失败' } }))
    }
  }
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)')
    const update = () => setIsMobile(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  const body = (
    <div className="bg-[var(--surface-subtle)] p-5">
      {item.agentStatus === 'completed' && item.agentAnalysis ? (
        <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
          {item.analyzedAt && <p className="text-xs text-[var(--text-faint)]">诊断于 {new Date(item.analyzedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</p>}
          <p className="text-base leading-7 font-medium text-[var(--foreground)]">{item.agentAnalysis.summary}</p>
          {item.agentAnalysis.strengths.length > 0 && (
            <div><p className="mb-1 text-sm font-medium text-[var(--text-secondary)]">做得好的地方</p><ul className="space-y-1">{item.agentAnalysis.strengths.map((point, index) => <li key={index} className="text-base leading-7 text-[var(--text-body)]">· {point}</li>)}</ul></div>
          )}
          {item.agentAnalysis.issues.length > 0 && (
            <div><p className="mb-1 text-sm font-medium text-[var(--text-secondary)]">问题</p><ul className="space-y-1">{item.agentAnalysis.issues.map((point, index) => <li key={index} className="text-base leading-7 text-[var(--text-body)]">· {point}</li>)}</ul></div>
          )}
          <div><p className="mb-1 text-sm font-medium text-[var(--text-secondary)]">标题建议</p><p className="text-base leading-7 text-[var(--text-body)]">{item.agentAnalysis.titleAdvice}</p></div>
          {item.topicSuggestions.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium text-[var(--text-secondary)]">选题建议</p>
              <div className="space-y-1.5">
                {item.topicSuggestions.map((suggestion, index) => (
                  <div key={index} className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium text-[var(--foreground)]">{suggestion.title}{suggestion.pillar && <span className="ml-1.5 rounded bg-[var(--surface-inset)] px-1.5 py-0.5 text-xs font-normal text-[var(--text-secondary)]">{suggestion.pillar}</span>}</p>
                      {saves[index]?.status === 'saved'
                        ? <span className="flex shrink-0 items-center gap-1 text-xs text-[var(--status-good-text)]"><Check className="size-3" />{(saves[index] as { existed: boolean }).existed ? '已在选题库' : '已加入'}</span>
                        : <button type="button" onClick={() => void save(index, suggestion)} disabled={saves[index]?.status === 'saving'} className="flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-strong)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"><Lightbulb className="size-3" />{saves[index]?.status === 'saving' ? '加入中…' : '加入选题库'}</button>}
                    </div>
                    {saves[index]?.status === 'failed' && <p className="mt-1 text-xs text-[var(--status-critical-text)]">{(saves[index] as { message: string }).message}</p>}
                    {suggestion.angle && <p className="mt-0.5 text-sm leading-6 text-[var(--text-secondary)]">切入角度：{suggestion.angle}</p>}
                    {suggestion.rationale && <p className="mt-0.5 text-sm leading-6 text-[var(--text-secondary)]">{suggestion.rationale}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : item.agentStatus === 'failed' ? (
        <p className="whitespace-pre-wrap break-words text-xs text-[var(--brand-accent-strong)]">{item.agentError ?? '诊断失败，请重试。'}</p>
      ) : (
        <p className="text-xs text-[var(--text-faint)]">暂无诊断结果。</p>
      )}

      <div className="mt-4 flex justify-end">
        <button type="button" onClick={onRetry} disabled={retrying} className="flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] disabled:opacity-50">{retrying ? <Loader variant="spinner" size={12} label="发起中" /> : <RotateCcw className="size-3" />}重新诊断</button>
      </div>
    </div>
  )

  if (isMobile) {
    return <BottomSheet open onOpenChange={(open) => { if (!open) onClose() }} snapPoints={[0.88, 0.96]} defaultSnap={0} title="AI 诊断" description={item.title} className="bg-[var(--surface-subtle)]">
      <div className="min-h-0 overflow-y-auto">{body}</div>
    </BottomSheet>
  }

  return <MorphingModal viewId={`diagnosis-${item.id}`} onClose={onClose} placement="center" className="max-h-[calc(100vh-48px)] max-w-[640px] bg-[var(--surface-subtle)]">
    <header className="flex shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-5 py-4">
      <div className="min-w-0"><h2 className="truncate text-lg font-semibold tracking-[-0.01em] text-[var(--foreground)]">{item.title}</h2></div>
      <button type="button" onClick={onClose} aria-label="关闭诊断弹窗" className="rounded-lg p-2 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25"><X className="size-4" /></button>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
  </MorphingModal>
}
