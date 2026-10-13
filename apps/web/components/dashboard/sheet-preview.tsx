import type { ImportedSheet } from '@/lib/xhs-import'

export function SheetPreview({ sheet }: { sheet: ImportedSheet }) {
  const columns = Math.max(sheet.headers.length, ...sheet.rows.slice(0, 8).map((row) => row.length), 1)
  const headers = Array.from({ length: columns }, (_, index) => sheet.headers[index] || `列 ${index + 1}`)

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]">
      <div className="flex items-center justify-between border-b border-[var(--border-faint)] px-4 py-3">
        <div><h3 className="text-base font-medium text-[var(--foreground)]">数据预览</h3><p className="mt-0.5 text-xs text-[var(--text-faint)]">显示前 {Math.min(8, sheet.rows.length)} 行，导入时保留全部记录</p></div>
        <span className="rounded-md bg-[var(--status-good-tint)] px-2 py-1 text-xs font-medium text-[var(--status-good-text)]">{sheet.recognizedAs}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="bg-[var(--surface-subtle)] text-[var(--text-faint)]"><tr><th className="w-12 px-4 py-2.5 font-medium">记录</th>{headers.map((header, index) => <th key={`${header}-${index}`} className="px-4 py-2.5 font-medium">{header}</th>)}</tr></thead>
          <tbody>{sheet.rows.slice(0, 8).map((row, rowIndex) => <tr key={rowIndex} className="border-t border-[var(--surface-inset)] text-[var(--text-body)]"><td className="px-4 py-2.5 text-[var(--text-faint)]">{rowIndex + 1}</td>{headers.map((_, columnIndex) => <td key={columnIndex} className="max-w-[280px] truncate px-4 py-2.5">{row[columnIndex] ?? <span className="text-[var(--border-strong)]">空</span>}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  )
}
