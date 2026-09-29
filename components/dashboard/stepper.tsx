import { Check } from 'lucide-react'

export function Stepper({ step }: { step: 1 | 2 | 3 }) {
  const steps = ['选择文件', '检查数据', '完成导入']
  return (
    <ol className="flex items-center" aria-label="导入进度">
      {steps.map((label, index) => {
        const number = (index + 1) as 1 | 2 | 3
        const done = number < step
        const active = number === step
        return (
          <li key={label} className={`flex items-center ${index < steps.length - 1 ? 'flex-1' : ''}`}>
            <div className="flex items-center gap-2">
              <span className={`flex size-6 items-center justify-center rounded-full text-sm font-semibold ${done || active ? 'bg-[var(--brand-accent)] text-white' : 'bg-[var(--border)] text-[var(--text-faint)]'}`}>
                {done ? <Check className="size-3.5" strokeWidth={2.4} /> : number}
              </span>
              <span className={`hidden text-sm sm:block ${active ? 'font-medium text-[var(--foreground)]' : 'text-[var(--text-faint)]'}`}>{label}</span>
            </div>
            {index < steps.length - 1 && <span className={`mx-3 h-px flex-1 ${done ? 'bg-[var(--brand-accent)]/45' : 'bg-[var(--border-strong)]'}`} />}
          </li>
        )
      })}
    </ol>
  )
}
