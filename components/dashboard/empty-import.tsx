import { AlertCircle, Check, FileCheck2, UploadCloud } from 'lucide-react'

export function EmptyImport({ onChoose, error }: { onChoose: () => void; error: string }) {
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,.55fr)]">
      <button onClick={onChoose} className="group relative flex min-h-[340px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)] px-8 text-center transition-colors hover:border-[var(--brand-accent-strong)] hover:bg-[var(--card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/30">
        <span className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[var(--brand-accent)]/45 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
        <span className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-[var(--brand-accent-tint)] text-[var(--brand-accent)] transition-transform duration-300 group-hover:-translate-y-1"><UploadCloud className="size-6" strokeWidth={1.8} /></span>
        <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)]">拖入小红书数据文件</h2>
        <p className="mt-2 max-w-sm text-base leading-7 text-[var(--text-secondary)]">支持账号趋势与笔记列表明细，也支持标准 CSV。确认后安全归档原文件。</p>
        <span className="mt-6 rounded-lg bg-[var(--primary)] px-4 py-2.5 text-sm font-medium text-white shadow-[0_1px_1px_rgba(0,0,0,.12)] group-hover:bg-[var(--primary-hover)]">选择文件</span>
        <span className="mt-3 text-xs text-[var(--text-faint)]">XLSX、XLS、CSV · 最大 20 MB</span>
        {error && <span className="mt-4 flex items-center gap-1.5 rounded-lg bg-[var(--brand-accent-tint)] px-3 py-2 text-sm text-[var(--brand-accent-strong)]"><AlertCircle className="size-3.5" />{error}</span>}
      </button>

      <aside className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex size-9 items-center justify-center rounded-xl bg-[var(--surface-inset)] text-[var(--text-secondary)]"><FileCheck2 className="size-4" /></div>
        <h3 className="mt-5 text-base font-semibold text-[var(--foreground)]">自动识别内容</h3>
        <ul className="mt-4 space-y-4">{[
          ['账号总体数据', '曝光、观看、点击率、观看时长、完播率'],
          ['内容表现明细', '标题、发布时间、互动、涨粉与观看效率'],
          ['每日趋势', '自动合并多个趋势工作表并统一日期'],
          ['格式清洗', '将百分比和“秒”转换成可计算数值'],
        ].map(([title, description]) => <li key={title} className="flex gap-3"><Check className="mt-0.5 size-3.5 shrink-0 text-[var(--status-good-text)]" /><div><p className="text-sm font-medium text-[var(--text-body)]">{title}</p><p className="mt-1 text-sm leading-5 text-[var(--muted-foreground)]">{description}</p></div></li>)}</ul>
        <div className="mt-auto rounded-xl bg-[var(--background)] p-3.5 text-sm leading-6 text-[var(--text-secondary)]"><span className="font-medium text-[var(--text-secondary)]">存储说明</span><br />浏览器本地解析；确认后原文件进入私有对象存储，标准化数据写入工作区数据库。</div>
      </aside>
    </div>
  )
}
