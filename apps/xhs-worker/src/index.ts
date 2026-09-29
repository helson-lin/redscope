import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { getBrowser } from './browser.ts'
import { runExport, type ExportRequest } from './export.ts'
import { getLogin, startLogin } from './login.ts'

// 只在内网被 API 调用，不对外暴露端口。storageState 明文只在请求/响应体里短暂出现，不落盘、不写日志。
const port = Number(process.env.PORT ?? 8789)
const maxBodyBytes = 2 * 1024 * 1024

// 同一账号同一时间只跑一个导出，避免并发操作触发风控
let exportQueue: Promise<unknown> = Promise.resolve()

function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

async function readJson(request: IncomingMessage) {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > maxBodyBytes) throw new Error('请求体过大')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as unknown
}

function parseExportBody(body: unknown): { storageState: string; request: ExportRequest } | null {
  const { storageState, request } = (body ?? {}) as { storageState?: unknown; request?: ExportRequest }
  if (typeof storageState !== 'string' || !request) return null
  if (request.kind === 'reports') {
    return Array.isArray(request.reports) && request.reports.every((report) => report === 'account-30-day' || report === 'note-list')
      ? { storageState, request }
      : null
  }
  if (request.kind === 'note-detail') {
    const note = request.note
    return typeof note?.sourceItemId === 'string' && typeof note.title === 'string' && typeof note.publishedAt === 'string'
      ? { storageState, request }
      : null
  }
  return null
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://worker')
  try {
    if (request.method === 'GET' && url.pathname === '/health') return send(response, 200, { ok: true })

    if (request.method === 'POST' && url.pathname === '/login') return send(response, 200, await startLogin())

    const loginMatch = url.pathname.match(/^\/login\/([\w-]+)$/)
    if (request.method === 'GET' && loginMatch) {
      const attempt = getLogin(loginMatch[1])
      return attempt ? send(response, 200, attempt) : send(response, 404, { error: '登录二维码已失效，请重新获取' })
    }

    if (request.method === 'POST' && url.pathname === '/export') {
      const parsed = parseExportBody(await readJson(request))
      if (!parsed) return send(response, 400, { error: '导出请求格式不正确' })
      const job = exportQueue.then(() => runExport(parsed.storageState, parsed.request))
      exportQueue = job.catch(() => undefined)
      return send(response, 200, await job)
    }

    send(response, 404, { error: 'not found' })
  } catch (error) {
    console.error(`${request.method} ${url.pathname} failed:`, error instanceof Error ? error.message : error)
    send(response, 500, { error: error instanceof Error ? error.message.slice(0, 300) : '同步服务出错' })
  }
})

await getBrowser()
server.listen(port, () => console.log(`xhs-worker listening on :${port}`))

const shutdown = async () => {
  server.close()
  await (await getBrowser()).close().catch(() => undefined)
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
