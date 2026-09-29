import { xhsLoginAttemptSchema, xhsReportSchema } from '@redscope/contracts'
import { z } from 'zod'

// API ↔ xhs-worker 的内部协议。worker 只负责浏览器操作，不连数据库、不解析文件；
// storageState 只在这条内网链路上以明文出现，落库前由 API 加密。

const loginStatusResponseSchema = xhsLoginAttemptSchema.extend({
  nickname: z.string().max(200).nullable(),
  // 仅在 status = confirmed 时返回一次，worker 随即丢弃
  storageState: z.string().max(2_000_000).nullable(),
})

const exportResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    nickname: z.string().max(200).nullable(),
    storageState: z.string().max(2_000_000),
    files: z.array(z.object({
      report: xhsReportSchema,
      fileName: z.string().min(1).max(500),
      contentType: z.string().max(200),
      base64: z.string(),
      noteSourceItemId: z.string().max(500).nullable(),
    })).max(200),
  }),
  z.object({ status: z.literal('login_required') }),
  // 验证码、滑块、风控提示等需要人工处理的情况，worker 不做任何绕过
  z.object({ status: z.literal('needs_attention'), reason: z.string().max(1000) }),
])

export type WorkerExportResponse = z.infer<typeof exportResponseSchema>

// 定时同步只导出账号和笔记列表；单篇明细一篇一份文件，只在用户针对某篇笔记发起时导出。
export type WorkerExportRequest =
  | { kind: 'reports'; reports: Array<Exclude<z.infer<typeof xhsReportSchema>, 'note-detail'>> }
  | { kind: 'note-detail'; note: { sourceItemId: string; title: string; publishedAt: string } }

export function isWorkerConfigured() {
  return Boolean(process.env.XHS_WORKER_URL)
}

async function callWorker<T>(path: string, schema: z.ZodType<T>, init: RequestInit & { timeoutMs: number }) {
  const baseUrl = process.env.XHS_WORKER_URL
  if (!baseUrl) throw new Error('XHS_WORKER_URL 未配置')
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init.headers },
    signal: AbortSignal.timeout(init.timeoutMs),
  })
  const body = await response.json().catch(() => null) as unknown
  if (!response.ok) {
    const message = (body as { error?: unknown } | null)?.error
    throw new Error(typeof message === 'string' ? message : `同步服务返回错误（${response.status}）`)
  }
  return schema.parse(body)
}

export function startWorkerLogin() {
  return callWorker('/login', loginStatusResponseSchema, { method: 'POST', body: '{}', timeoutMs: 45_000 })
}

export function getWorkerLogin(attemptId: string) {
  return callWorker(`/login/${encodeURIComponent(attemptId)}`, loginStatusResponseSchema, { method: 'GET', timeoutMs: 15_000 })
}

export function exportFromWorker(storageState: string, request: WorkerExportRequest) {
  return callWorker('/export', exportResponseSchema, {
    method: 'POST',
    body: JSON.stringify({ storageState, request }),
    timeoutMs: 10 * 60_000,
  })
}
