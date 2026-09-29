import { Database } from 'lucide-react'

export function EmptyDashboard({ onImport }: { onImport: () => void }) {
  return (
    <div className="flex min-h-[480px] items-center justify-center">
      <div className="max-w-sm text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[var(--surface-inset)] text-[var(--muted-foreground)]"><Database className="size-5" /></span>
        <h2 className="mt-4 text-xl font-semibold">还没有可分析的数据</h2>
        <p className="mt-2 text-base leading-7 text-[var(--text-secondary)]">先导入小红书创作者中心导出的数据文件。</p>
        <button onClick={onImport} className="mt-5 rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm text-white">开始导入</button>
      </div>
    </div>
  )
}
