import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, Check, RefreshCw, Smartphone, X } from 'lucide-react'
import type { XhsLoginAttempt } from '@redscope/contracts'
import { MorphingModal } from '@/components/motion/morphing-modal'
import { Loader } from '@/components/motion/loader'
import { pollXhsLogin, startXhsLogin } from '@/lib/import-api'

const pollIntervalMs = 2_000

type View =
  | { kind: 'loading' }
  | { kind: 'qr'; attempt: XhsLoginAttempt }
  | { kind: 'expired' }
  | { kind: 'error'; message: string }
  | { kind: 'confirmed' }

export function XhsLoginDialog({ open, onClose, onConnected }: {
  open: boolean
  onClose: () => void
  onConnected: () => void
}) {
  const [view, setView] = useState<View>({ kind: 'loading' })
  const session = useRef(0)

  const begin = async () => {
    const current = ++session.current
    setView({ kind: 'loading' })
    try {
      const attempt = await startXhsLogin()
      if (session.current === current) setView({ kind: 'qr', attempt })
    } catch (cause) {
      if (session.current === current) setView({ kind: 'error', message: cause instanceof Error ? cause.message : '暂时无法获取登录二维码' })
    }
  }

  useEffect(() => {
    if (!open) {
      session.current += 1
      return
    }
    void begin()
  }, [open])

  const attemptId = view.kind === 'qr' ? view.attempt.id : null
  useEffect(() => {
    if (!attemptId) return
    const current = session.current
    const timer = setInterval(async () => {
      try {
        const attempt = await pollXhsLogin(attemptId)
        if (session.current !== current) return
        if (attempt.status === 'confirmed') {
          setView({ kind: 'confirmed' })
          onConnected()
        } else if (attempt.status === 'expired') {
          setView({ kind: 'expired' })
        } else if (attempt.status === 'failed') {
          setView({ kind: 'error', message: attempt.error ?? '登录失败，请重新扫码' })
        }
      } catch (cause) {
        if (session.current === current) setView({ kind: 'error', message: cause instanceof Error ? cause.message : '登录状态查询失败' })
      }
    }, pollIntervalMs)
    return () => clearInterval(timer)
  }, [attemptId, onConnected])

  return (
    <MorphingModal viewId={open ? view.kind : null} onClose={onClose} placement="center" className="max-w-[380px] bg-[var(--surface-subtle)]">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-[-0.01em] text-[var(--foreground)]">扫码连接小红书</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="关闭扫码弹窗" className="-mr-2 -mt-1 rounded-lg p-2 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25"><X className="size-4" /></button>
      </div>

      <div className="mt-5 flex aspect-square w-full items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--card)]" aria-live="polite">
        {view.kind === 'loading' && <div className="text-center"><Loader variant="spinner" size={22} label="正在获取二维码" className="mx-auto text-[var(--brand-accent)]" /><p className="mt-3 text-sm text-[var(--muted-foreground)]">正在打开创作者中心…</p></div>}
        {view.kind === 'qr' && view.attempt.qrDataUrl && <img src={view.attempt.qrDataUrl} alt="小红书登录二维码" className="size-[78%] [image-rendering:pixelated]" />}
        {view.kind === 'expired' && <StatusBlock icon={<RefreshCw className="size-5" />} title="二维码已过期" description="重新获取后再扫码。" action={<RetryButton onClick={() => void begin()} label="刷新二维码" />} />}
        {view.kind === 'error' && <StatusBlock tone="error" icon={<AlertCircle className="size-5" />} title="没能完成连接" description={view.message} action={<RetryButton onClick={() => void begin()} label="重新获取" />} />}
        {view.kind === 'confirmed' && <StatusBlock tone="success" icon={<Check className="size-5" strokeWidth={2.2} />} title="已连接" description="正在进行首次同步，完成后数据会出现在看板里。" action={<button type="button" onClick={onClose} className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--primary-hover)]">完成</button>} />}
      </div>

      {(view.kind === 'qr' || view.kind === 'loading') && (
        <div className="mt-4 flex gap-3 rounded-xl bg-[var(--surface-inset)] px-3.5 py-3">
          <Smartphone className="mt-0.5 size-4 shrink-0 text-[var(--muted-foreground)]" />
          <p className="text-sm leading-6 text-[var(--text-secondary)]">打开小红书 App，扫一扫后在手机上确认登录。二维码 4 分钟内有效。<span className="mt-1 block text-xs leading-5 text-[var(--text-faint)]">扫码即同意小红书的用户协议与隐私政策。登录状态加密保存，仅用于导出你的创作者数据。</span></p>
        </div>
      )}
    </MorphingModal>
  )
}

function StatusBlock({ icon, title, description, action, tone = 'neutral' }: {
  icon: ReactNode
  title: string
  description: string
  action: ReactNode
  tone?: 'neutral' | 'success' | 'error'
}) {
  const iconClass = tone === 'success' ? 'bg-[var(--status-good-tint)] text-[var(--status-good-text)]' : tone === 'error' ? 'bg-[var(--brand-accent-tint)] text-[var(--brand-accent-strong)]' : 'bg-[var(--surface-inset)] text-[var(--text-secondary)]'
  return (
    <div className="flex flex-col items-center px-8 text-center">
      <span className={`flex size-12 items-center justify-center rounded-full ${iconClass}`}>{icon}</span>
      <p className="mt-4 text-base font-semibold text-[var(--foreground)]">{title}</p>
      <p className="mt-1.5 text-sm leading-6 text-[var(--text-secondary)]">{description}</p>
      <div className="mt-5">{action}</div>
    </div>
  )
}

function RetryButton({ onClick, label }: { onClick: () => void; label: string }) {
  return <button type="button" onClick={onClick} className="flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3.5 py-2 text-sm text-[var(--text-body)] hover:bg-[var(--background)]"><RefreshCw className="size-3.5" />{label}</button>
}
