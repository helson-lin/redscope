import { AlertCircle, CheckCircle2, FileSpreadsheet } from 'lucide-react'
import type { ImportedSheet } from '@/lib/xhs-import'

export function SheetStatus({ sheet, active, onClick }: { sheet: ImportedSheet; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${active ? 'bg-[var(--surface-inset)]' : 'hover:bg-[var(--background)]'}`}>
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${active ? 'bg-[var(--primary)] text-white' : 'bg-[var(--surface-inset)] text-[var(--muted-foreground)]'}`}><FileSpreadsheet className="size-4" /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-[var(--foreground)]">{sheet.name}</span><span className="mt-0.5 block truncate text-xs text-[var(--text-faint)]">{sheet.recognizedAs} · {sheet.validRows} 行</span></span>
      {sheet.issueRows ? <AlertCircle className="size-3.5 text-[var(--status-warn)]" /> : <CheckCircle2 className="size-3.5 text-[var(--status-good-text)] opacity-70" />}
    </button>
  )
}
