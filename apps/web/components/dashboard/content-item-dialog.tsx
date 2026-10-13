import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { BottomSheet } from '@/components/motion/bottom-sheet'
import { MorphingModal } from '@/components/motion/morphing-modal'
import { ContentItemEditor } from '@/components/dashboard/content-item-editor'
import type { ContentItem } from '@/lib/xhs-import'

export function ContentItemDialog({ importId, item, onClose, onSaved, onUpdated }: {
  importId: string
  item: ContentItem
  onClose: () => void
  onSaved: (item: ContentItem) => void
  onUpdated: (item: ContentItem) => void
}) {
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)')
    const update = () => setIsMobile(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  const editor = <ContentItemEditor importId={importId} item={item} onCancel={onClose} onSaved={onSaved} onUpdated={onUpdated} />
  if (isMobile) {
    return <BottomSheet open onOpenChange={(open) => { if (!open) onClose() }} snapPoints={[0.88, 0.96]} defaultSnap={0} title="编辑笔记数据" description={item.title} className="bg-[var(--surface-subtle)]">
      <div className="min-h-0 overflow-y-auto">{editor}</div>
    </BottomSheet>
  }

  return <MorphingModal viewId={item.id} onClose={onClose} placement="center" className="max-h-[calc(100vh-48px)] max-w-[1040px] bg-[var(--surface-subtle)]">
    <header className="flex shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-5 py-4">
      <div className="min-w-0"><h2 className="truncate text-lg font-semibold tracking-[-0.01em] text-[var(--foreground)]">编辑笔记数据</h2></div>
      <button type="button" onClick={onClose} aria-label="关闭编辑弹窗" className="rounded-lg p-2 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25"><X className="size-4" /></button>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto">{editor}</div>
  </MorphingModal>
}
