import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { FileSpreadsheet, MoreHorizontal, UploadCloud } from 'lucide-react'
import { EmptyDashboard } from '@/components/dashboard/empty-dashboard'
import { Loader } from '@/components/motion/loader'
import type { ImportSummary } from '@redscope/contracts'
import { fetchImports } from '@/lib/import-api'
import { sourceLabel } from '@/lib/dashboard/format'

export function ImportHistory({ onImport }: { onImport: () => void }) {
  const [imports, setImports] = useState<ImportSummary[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoaded(false)
    fetchImports()
      .catch(() => [])
      .then((data) => { if (!cancelled) { setImports(data ?? []); setLoaded(true) } })
    return () => { cancelled = true }
  }, [])

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="w-full">
      <div className="mb-6 flex items-end justify-between">
        <div><h1 className="text-2xl font-semibold tracking-[-0.02em]">导入记录</h1></div>
        <button onClick={onImport} className="flex items-center gap-2 rounded-lg bg-[var(--primary)] px-3 py-2 text-sm text-white"><UploadCloud className="size-3.5" />新建导入</button>
      </div>
      {!loaded ? (
        <div className="flex min-h-[390px] items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)]"><div className="text-center"><Loader variant="spinner" size={22} label="正在加载导入记录" className="mx-auto text-[var(--brand-accent)]" /><p className="mt-3 text-sm text-[var(--muted-foreground)]">正在加载导入记录…</p></div></div>
      ) : imports.length ? (
        <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
          <div className="grid grid-cols-[minmax(220px,1.6fr)_1fr_1fr_44px] items-center gap-4 bg-[var(--surface-subtle)] px-4 py-2.5 text-xs font-medium text-[var(--text-faint)]"><span>文件</span><span>导入时间</span><span>状态</span><span /></div>
          {imports.map((item) => (
            <div key={item.id} className="grid grid-cols-[minmax(220px,1.6fr)_1fr_1fr_44px] items-center gap-4 border-t border-[var(--surface-inset)] px-4 py-3">
              <div className="flex min-w-0 items-center gap-3"><span className="flex size-8 items-center justify-center rounded-lg bg-[var(--brand-accent-tint)] text-[var(--brand-accent)]"><FileSpreadsheet className="size-4" /></span><div className="min-w-0"><p className="truncate text-sm font-medium">{item.fileName}</p><p className="mt-0.5 text-xs text-[var(--text-faint)]">{sourceLabel(item.source)} · {item.sheetCount} 个工作表 · {item.totalRows} 行</p></div></div>
              <span className="text-xs text-[var(--muted-foreground)]">{new Date(item.importedAt).toLocaleString('zh-CN', { hour12: false })}</span>
              <span><i className="rounded-md bg-[var(--status-good-tint)] px-2 py-1 text-xs not-italic text-[var(--status-good-text)]">已完成</i></span>
              <button aria-label="更多操作" className="rounded-md p-1.5 text-[var(--text-faint)] hover:bg-[var(--surface-inset)]"><MoreHorizontal className="size-4" /></button>
            </div>
          ))}
        </div>
      ) : <EmptyDashboard onImport={onImport} />}
    </motion.div>
  )
}
