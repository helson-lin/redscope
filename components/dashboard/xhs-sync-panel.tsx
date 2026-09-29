import { useCallback, useState } from 'react'
import { AlertCircle, CheckCircle2, Clock3, QrCode, RefreshCw, Unplug, XCircle } from 'lucide-react'
import type { XhsSyncRun } from '@redscope/contracts'
import { Loader } from '@/components/motion/loader'
import { XhsLoginDialog } from '@/components/dashboard/xhs-login-dialog'
import { disconnectXhs, triggerXhsSync } from '@/lib/import-api'
import { useXhsConnection } from '@/lib/hooks/use-xhs-connection'

const reportLabels: Record<XhsSyncRun['files'][number]['report'], string> = {
  'account-30-day': '近 30 日数据',
  'note-list': '笔记列表',
  'note-detail': '单篇明细',
}

const timeFormat = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })

export function describeRun(run: XhsSyncRun) {
  if (run.status === 'running') return '同步中…'
  if (run.error) return run.error
  const imported = run.files.filter((file) => file.outcome === 'imported').map((file) => reportLabels[file.report])
  const unchanged = run.files.filter((file) => file.outcome === 'unchanged').length
  const failed = run.files.filter((file) => file.outcome === 'failed')
  return [
    imported.length ? `已更新${imported.join('、')}` : '',
    unchanged ? `${unchanged} 份无变化` : '',
    failed.length ? `${failed.map((file) => reportLabels[file.report]).join('、')}失败` : '',
  ].filter(Boolean).join(' · ') || '没有导出文件'
}

export function XhsSyncPanel({ onSynced }: { onSynced: (run: XhsSyncRun) => void }) {
  const { connection, loaded, error, refresh, runAndWait, setConnection } = useXhsConnection()
  const [loginOpen, setLoginOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [actionError, setActionError] = useState('')
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false)

  const syncNow = async (trigger: () => Promise<unknown> = triggerXhsSync) => {
    setSyncing(true)
    setActionError('')
    try {
      const run = await runAndWait(trigger)
      if (run) onSynced(run)
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : '同步失败，请稍后重试')
    } finally {
      setSyncing(false)
    }
  }

  // 扫码成功后 API 已经自动开始首次同步，这里只需等它结束
  const handleConnected = useCallback(() => {
    void syncNow(() => refresh())
  }, [refresh, runAndWait])

  const disconnect = async () => {
    setConfirmingDisconnect(false)
    setActionError('')
    try {
      setConnection(await disconnectXhs())
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : '断开失败，请稍后重试')
    }
  }

  if (!loaded) {
    return <section className="flex h-[76px] items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] px-4"><Loader variant="spinner" size={16} label="正在读取同步状态" className="text-[var(--brand-accent)]" /><p className="text-sm text-[var(--muted-foreground)]">正在读取自动同步状态…</p></section>
  }

  if (!connection) {
    return <section role="alert" className="flex items-center gap-3 rounded-2xl border border-[var(--status-warn-border)] bg-[var(--status-warn-tint)] px-4 py-3"><AlertCircle className="size-4 shrink-0 text-[var(--status-warn)]" /><p className="flex-1 text-sm text-[var(--status-warn-text)]">{error || '无法获取自动同步状态'}</p><button type="button" onClick={() => void refresh()} className="rounded-lg px-3 py-1.5 text-sm text-[var(--status-warn-text)] hover:bg-[var(--status-warn-tint)]">重试</button></section>
  }

  const lastRun = connection.recentRuns[0]
  const running = syncing || lastRun?.status === 'running'
  const needsLogin = connection.status === 'needs_login' || connection.status === 'needs_attention'
  const disabled = !connection.syncEnabled

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--card)]">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
        <span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${connection.status === 'active' ? 'bg-[var(--brand-accent-tint)] text-[var(--brand-accent)]' : 'bg-[var(--surface-inset)] text-[var(--text-secondary)]'}`}>
          {running ? <Loader variant="spinner" size={18} label="同步中" /> : <RefreshCw className="size-5" strokeWidth={1.8} />}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-medium text-[var(--foreground)]">{connection.status === 'disconnected' ? '自动同步小红书数据' : connection.nickname ?? '小红书账号'}</h2>
            <StatusPill status={connection.status} />
          </div>
          <p className="mt-1 text-xs leading-5 text-[var(--text-faint)]">
            {disabled
              ? '同步服务尚未配置（需要 XHS_WORKER_URL 与 XHS_SESSION_KEY），可继续手动导入文件。'
              : connection.status === 'disconnected'
                ? '扫码连接创作者中心后，每小时自动导出账号近 30 日数据与近半年笔记列表，内容无变化时不重复导入。'
                : needsLogin
                  ? connection.statusReason ?? '登录已失效，请重新扫码后继续同步。'
                  : <>每小时同步账号与笔记列表{connection.nextRunAt && !running ? ` · 下次 ${timeFormat.format(new Date(connection.nextRunAt))}` : ''}</>}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!disabled && (connection.status === 'disconnected' || needsLogin) && (
            <button type="button" onClick={() => setLoginOpen(true)} className="flex items-center gap-2 rounded-lg bg-[var(--primary)] px-3.5 py-2 text-sm font-medium text-white hover:bg-[var(--primary-hover)]"><QrCode className="size-3.5" />{needsLogin ? '重新扫码' : '扫码连接'}</button>
          )}
          {!disabled && connection.status === 'active' && (
            <button type="button" onClick={() => void syncNow()} disabled={running} className="flex items-center gap-2 rounded-lg bg-[var(--primary)] px-3.5 py-2 text-sm font-medium text-white hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-70">
              {running ? <><Loader variant="dots" size={14} label="同步中" />同步中</> : <><RefreshCw className="size-3.5" />立即同步</>}
            </button>
          )}
          {connection.status !== 'disconnected' && !confirmingDisconnect && (
            <button type="button" onClick={() => setConfirmingDisconnect(true)} disabled={running} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-[var(--muted-foreground)] hover:bg-[var(--surface-inset)] disabled:opacity-50"><Unplug className="size-3.5" />断开</button>
          )}
          {confirmingDisconnect && (
            <div className="flex items-center gap-1.5 rounded-lg bg-[var(--brand-accent-tint)] py-1 pl-3 pr-1">
              <span className="text-xs text-[var(--brand-accent-strong)]">清除登录状态？</span>
              <button type="button" onClick={() => void disconnect()} className="rounded-md bg-[var(--card)] px-2.5 py-1 text-xs font-medium text-[var(--brand-accent-strong)] hover:bg-[var(--brand-accent-tint)]">断开</button>
              <button type="button" onClick={() => setConfirmingDisconnect(false)} className="rounded-md px-2 py-1 text-xs text-[var(--muted-foreground)] hover:bg-[var(--card)]/70">取消</button>
            </div>
          )}
        </div>
      </div>

      {actionError && <p role="alert" className="border-t border-[var(--surface-inset)] px-4 py-2.5 text-xs text-[var(--brand-accent-strong)]">{actionError}</p>}

      {connection.recentRuns.length > 0 && (
        <ol className="border-t border-[var(--surface-inset)] px-4 py-2" aria-label="最近同步记录">
          {connection.recentRuns.slice(0, 4).map((run) => (
            <li key={run.id} className="flex items-center gap-3 py-1.5 text-xs">
              <RunIcon run={run} />
              <span className="w-[86px] shrink-0 tabular-nums text-[var(--text-faint)]">{timeFormat.format(new Date(run.startedAt))}</span>
              <span className="w-[52px] shrink-0 text-[var(--text-faint)]">{run.trigger === 'schedule' ? '定时' : run.trigger === 'note' ? '单篇' : '手动'}</span>
              <span className={`min-w-0 truncate ${run.status === 'failed' ? 'text-[var(--brand-accent-strong)]' : 'text-[var(--text-secondary)]'}`} title={describeRun(run)}>{describeRun(run)}</span>
            </li>
          ))}
        </ol>
      )}

      <XhsLoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} onConnected={handleConnected} />
    </section>
  )
}

function StatusPill({ status }: { status: 'disconnected' | 'active' | 'needs_login' | 'needs_attention' }) {
  if (status === 'disconnected') return null
  const config = {
    active: { label: '已连接', className: 'bg-[var(--status-good-tint)] text-[var(--status-good-text)]', icon: CheckCircle2 },
    needs_login: { label: '需要重新扫码', className: 'bg-[var(--status-warn-tint)] text-[var(--status-warn-text)]', icon: AlertCircle },
    needs_attention: { label: '需要处理', className: 'bg-[var(--status-warn-tint)] text-[var(--status-warn-text)]', icon: AlertCircle },
  }[status]
  const Icon = config.icon
  return <span className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs ${config.className}`}><Icon className="size-3" />{config.label}</span>
}

function RunIcon({ run }: { run: XhsSyncRun }) {
  if (run.status === 'running') return <Clock3 aria-label="同步中" className="size-3.5 shrink-0 text-[var(--text-faint)]" />
  if (run.status === 'failed') return <XCircle aria-label="失败" className="size-3.5 shrink-0 text-[var(--brand-accent-strong)]" />
  if (run.status === 'partial') return <AlertCircle aria-label="部分成功" className="size-3.5 shrink-0 text-[var(--status-warn)]" />
  return <CheckCircle2 aria-label="成功" className="size-3.5 shrink-0 text-[var(--status-good-text)]" />
}
