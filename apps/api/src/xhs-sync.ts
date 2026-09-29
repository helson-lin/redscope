import type { XhsConnection, XhsLoginAttempt, XhsSyncFileResult, XhsSyncRun } from '@redscope/contracts'
import { deleteXhsConnection, failInterruptedXhsSyncRuns, finishXhsSyncRun, getLatestContentItemRef, getXhsConnection, listXhsSyncRuns, pool, saveXhsSession, setXhsConnectionStatus, startXhsSyncRun } from './db.ts'
import { ingestExportFile } from './ingest.ts'
import { decryptSession, encryptSession, isSessionKeyConfigured } from './session-crypto.ts'
import { exportFromWorker, getWorkerLogin, isWorkerConfigured, startWorkerLogin, type WorkerExportRequest } from './xhs-worker.ts'

const syncIntervalMs = 60 * 60_000
// 多个 API 实例时只允许一个在同步；键值任意但必须全局唯一。
const syncLockKey = 7_302_615

let nextRunAt: Date | null = null
let running = false

export function isSyncEnabled() {
  return isWorkerConfigured() && isSessionKeyConfigured()
}

export async function getConnection(): Promise<XhsConnection> {
  const [record, recentRuns] = await Promise.all([getXhsConnection(), listXhsSyncRuns(10)])
  return {
    status: record?.sessionCiphertext ? record.status : 'disconnected',
    nickname: record?.nickname ?? null,
    statusReason: record?.statusReason ?? null,
    connectedAt: record?.connectedAt ?? null,
    syncEnabled: isSyncEnabled(),
    nextRunAt: nextRunAt?.toISOString() ?? null,
    recentRuns,
  }
}

function toPublicAttempt(attempt: Awaited<ReturnType<typeof startWorkerLogin>>): XhsLoginAttempt {
  return { id: attempt.id, status: attempt.status, qrDataUrl: attempt.qrDataUrl, error: attempt.error }
}

export async function startLogin() {
  return toPublicAttempt(await startWorkerLogin())
}

export async function pollLogin(attemptId: string) {
  const attempt = await getWorkerLogin(attemptId)
  if (attempt.status === 'confirmed') {
    if (!attempt.storageState) throw new Error('登录成功但未取得会话，请重新扫码')
    await saveXhsSession({ nickname: attempt.nickname, sessionCiphertext: encryptSession(attempt.storageState), isNewLogin: true })
    // 刚连上就拉一次，用户不用等到下一个整点才看到数据
    void triggerSync('manual')
  }
  return toPublicAttempt(attempt)
}

export async function disconnect() {
  await deleteXhsConnection()
}

export type TriggerResult = 'started' | 'busy' | 'not_connected' | 'disabled' | 'note_not_found'

const scheduledReports: WorkerExportRequest = { kind: 'reports', reports: ['account-30-day', 'note-list'] }

export function triggerSync(trigger: Exclude<XhsSyncRun['trigger'], 'note'>) {
  return startRun(trigger, async () => scheduledReports)
}

export function triggerNoteSync(sourceItemId: string) {
  return startRun('note', async () => {
    const note = await getLatestContentItemRef(sourceItemId)
    return note ? { kind: 'note-detail', note: { sourceItemId, ...note } } : null
  })
}

// 账号、列表和单篇导出共用一个浏览器会话，同一时间只跑一个，避免并发操作同一账号。
async function startRun(trigger: XhsSyncRun['trigger'], buildRequest: () => Promise<WorkerExportRequest | null>): Promise<TriggerResult> {
  if (!isSyncEnabled()) return 'disabled'
  if (running) return 'busy'
  const connection = await getXhsConnection()
  if (!connection?.sessionCiphertext || connection.status !== 'active') return 'not_connected'
  const request = await buildRequest()
  if (!request) return 'note_not_found'

  running = true
  void runSync(trigger, connection.sessionCiphertext, request)
    .catch((error) => console.error('xhs sync crashed', error))
    .finally(() => { running = false })
  return 'started'
}

async function runSync(trigger: XhsSyncRun['trigger'], sessionCiphertext: Buffer, request: WorkerExportRequest) {
  const lockClient = await pool.connect()
  try {
    const lock = await lockClient.query('SELECT pg_try_advisory_lock($1) AS acquired', [syncLockKey])
    if (!lock.rows[0].acquired) return

    const runId = await startXhsSyncRun(trigger)
    const files: XhsSyncFileResult[] = []
    try {
      let storageState: string
      try {
        storageState = decryptSession(sessionCiphertext)
      } catch {
        // 通常是 XHS_SESSION_KEY 换过了：旧会话解不开，只能重新扫码
        await setXhsConnectionStatus('needs_login', '会话无法解密，请重新扫码')
        await finishXhsSyncRun(runId, { status: 'failed', files, error: '会话无法解密，请重新扫码' })
        return
      }
      const result = await exportFromWorker(storageState, request)
      if (result.status === 'login_required') {
        await setXhsConnectionStatus('needs_login', '登录已失效，请重新扫码')
        await finishXhsSyncRun(runId, { status: 'failed', files, error: '登录已失效，请重新扫码' })
        return
      }
      if (result.status === 'needs_attention') {
        await setXhsConnectionStatus('needs_attention', result.reason)
        await finishXhsSyncRun(runId, { status: 'failed', files, error: result.reason })
        return
      }

      // 平台会续期 Cookie，每次都写回最新的会话，避免过几天后失效
      await saveXhsSession({ nickname: result.nickname, sessionCiphertext: encryptSession(result.storageState), isNewLogin: false })

      for (const file of result.files) {
        try {
          // 以 API 发出的请求为准：单篇明细只能归到请求的那篇笔记，定时同步不接收单篇明细
          if ((file.report === 'note-detail') !== (request.kind === 'note-detail')) throw new Error('导出的报表类型与请求不符')
          const outcome = await ingestExportFile({
            bytes: Buffer.from(file.base64, 'base64'),
            fileName: file.fileName,
            contentType: file.contentType,
            noteSourceItemId: request.kind === 'note-detail' ? request.note.sourceItemId : null,
          })
          files.push({
            report: file.report,
            fileName: file.fileName,
            outcome: outcome.outcome,
            importId: outcome.outcome === 'imported' ? outcome.data.id : null,
            error: null,
          })
        } catch (error) {
          files.push({ report: file.report, fileName: file.fileName, outcome: 'failed', importId: null, error: errorMessage(error) })
        }
      }

      const failed = files.filter((file) => file.outcome === 'failed').length
      const status = failed === 0 ? 'succeeded' : failed === files.length ? 'failed' : 'partial'
      await finishXhsSyncRun(runId, { status, files, error: null })
    } catch (error) {
      await finishXhsSyncRun(runId, { status: 'failed', files, error: errorMessage(error) })
    }
  } finally {
    await lockClient.query('SELECT pg_advisory_unlock($1)', [syncLockKey]).catch(() => undefined)
    lockClient.release()
  }
}

function errorMessage(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1000)
}

// 对齐到整点，再加最多 5 分钟随机偏移，避免每次都在同一秒请求平台。
function millisUntilNextRun(now = Date.now()) {
  const nextHour = Math.ceil((now + 1) / syncIntervalMs) * syncIntervalMs
  return nextHour - now + Math.floor(Math.random() * 5 * 60_000)
}

export async function startSyncScheduler() {
  await failInterruptedXhsSyncRuns()
  if (!isSyncEnabled()) {
    console.log('xhs sync disabled: XHS_WORKER_URL or XHS_SESSION_KEY is not configured')
    return
  }
  const schedule = () => {
    const delay = millisUntilNextRun()
    nextRunAt = new Date(Date.now() + delay)
    setTimeout(async () => {
      await triggerSync('schedule').catch((error) => console.error('xhs scheduled sync failed', error))
      schedule()
    }, delay).unref()
  }
  schedule()
}
