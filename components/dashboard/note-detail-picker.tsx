import { useState } from 'react'
import { CheckCircle2, Search } from 'lucide-react'
import type { ContentItem } from '@/lib/xhs-import'

export function NoteDetailPicker({ contentItems, selectedItemId, onSelect }: {
  contentItems: ContentItem[]
  selectedItemId: string
  onSelect: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const filtered = query.trim()
    ? contentItems.filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase()))
    : contentItems

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3">
      <div className="flex items-center justify-between px-2 pb-2 pt-1">
        <h2 className="text-sm font-medium text-[var(--foreground)]">关联笔记</h2>
        <span className="text-xs text-[var(--text-faint)]">{filtered.length} / {contentItems.length}</span>
      </div>
      <div className="relative px-1 pb-2">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-faint)]" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="按标题过滤"
          className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--card)] pl-8 pr-2.5 text-base text-[var(--text-body)] outline-none focus:border-[var(--border-strong)]"
        />
      </div>
      <div className="max-h-[280px] space-y-1 overflow-y-auto">
        {filtered.length === 0 && <p className="px-3 py-4 text-center text-xs text-[var(--text-faint)]">没有匹配的笔记</p>}
        {filtered.map((item) => {
          const active = item.id === selectedItemId
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left transition-colors ${active ? 'bg-[var(--surface-inset)]' : 'hover:bg-[var(--background)]'}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-[var(--foreground)]">{item.title}</span>
                <span className="mt-0.5 block text-xs text-[var(--text-faint)]">
                  {new Date(item.publishedAt).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}
                </span>
              </span>
              {active && <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[var(--status-good-text)]" />}
            </button>
          )
        })}
      </div>
    </section>
  )
}
