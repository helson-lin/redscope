import { randomUUID } from 'node:crypto'
import type { BrowserContext, Page } from 'playwright'
import { creatorOrigin, gotoCreator, isLoginUrl, newCreatorContext, randomDelay } from './browser.ts'

type AttemptStatus = 'pending' | 'scanned' | 'confirmed' | 'expired' | 'failed'

type Attempt = {
  id: string
  status: AttemptStatus
  qrDataUrl: string | null
  error: string | null
  nickname: string | null
  storageState: string | null
  context: BrowserContext
  createdAt: number
}

const attempts = new Map<string, Attempt>()
const attemptTtlMs = 4 * 60_000
// 轮询间隔加抖动，避免固定 1.5s 的机器节拍
const pollIntervalMinMs = 1_200
const pollIntervalMaxMs = 2_600

export async function startLogin() {
  const context = await newCreatorContext()
  const attempt: Attempt = {
    id: randomUUID(),
    status: 'pending',
    qrDataUrl: null,
    error: null,
    nickname: null,
    storageState: null,
    context,
    createdAt: Date.now(),
  }
  try {
    const page = await context.newPage()
    await gotoCreator(page, '/login')
    const box = page.locator('.login-box-container')
    await box.waitFor({ timeout: 30_000 })
    // 默认是短信登录，右上角的图标切换到扫码登录
    await box.locator('img').first().click()
    await page.getByText('APP扫一扫登录').waitFor({ timeout: 15_000 })
    attempt.qrDataUrl = await captureQr(page)
  } catch (error) {
    await context.close().catch(() => undefined)
    throw error
  }
  attempts.set(attempt.id, attempt)
  void watchAttempt(attempt)
  return toResponse(attempt)
}

// 二维码是登录框里 ≥120px 的那张图（类名是 CSS-in-JS 哈希，不能依赖）。
// 切到扫码登录后要再请求一次才渲染出来，src 本身就是 PNG data URL，直接取用。
async function captureQr(page: Page) {
  const handle = await page.waitForFunction(() => {
    const images = [...document.querySelectorAll<HTMLImageElement>('.login-box-container img')]
    const qr = images.find((image) => image.getBoundingClientRect().width >= 120 && image.complete && image.naturalWidth > 0)
    return qr?.src ?? null
  }, undefined, { timeout: 15_000 })
  const src = (await handle.jsonValue())!
  if (src.startsWith('data:image/')) return src
  const png = await page.locator(`.login-box-container img[src="${src}"]`).screenshot({ type: 'png' })
  return `data:image/png;base64,${png.toString('base64')}`
}

async function watchAttempt(attempt: Attempt) {
  const page = attempt.context.pages()[0]
  let nickname: string | null = null
  // 页面崩溃后 page.url() 仍返回登录地址，轮询会一直停在「等待扫码」；直接判为失败，让用户重新获取二维码
  let crashed = false
  page.on('crash', () => { crashed = true })
  page.on('response', async (response) => {
    if (!response.url().startsWith(`${creatorOrigin}/api/galaxy/user/info`)) return
    const body = await response.json().catch(() => null) as { data?: { userName?: unknown } } | null
    if (typeof body?.data?.userName === 'string') nickname = body.data.userName
  })

  try {
    while (attempt.status === 'pending' || attempt.status === 'scanned') {
      if (Date.now() - attempt.createdAt > attemptTtlMs) {
        attempt.status = 'expired'
        break
      }
      await randomDelay(pollIntervalMinMs, pollIntervalMaxMs)
      if (crashed) {
        attempt.status = 'failed'
        attempt.error = '登录页面意外崩溃，请重新获取二维码'
        break
      }
      if (!isLoginUrl(page.url())) {
        // 登录后首页会请求用户信息，等它回来再导出会话，Cookie 也更完整
        await page.waitForLoadState('domcontentloaded')
        await randomDelay(2_000, 4_000)
        attempt.nickname = nickname
        attempt.storageState = JSON.stringify(await attempt.context.storageState())
        attempt.status = 'confirmed'
        break
      }
      if (await page.getByText('刷新', { exact: true }).isVisible().catch(() => false)) {
        attempt.status = 'expired'
        break
      }
    }
  } catch (error) {
    attempt.status = 'failed'
    attempt.error = error instanceof Error ? error.message : String(error)
  } finally {
    await attempt.context.close().catch(() => undefined)
    // 已确认的会话只等 API 取走一次；其他终态保留一会儿供前端查询
    setTimeout(() => attempts.delete(attempt.id), 5 * 60_000).unref()
  }
}

export function getLogin(id: string) {
  const attempt = attempts.get(id)
  if (!attempt) return null
  const response = toResponse(attempt)
  if (attempt.status === 'confirmed') {
    // 会话明文只交出一次
    attempts.delete(id)
  }
  return response
}

function toResponse(attempt: Attempt) {
  return {
    id: attempt.id,
    status: attempt.status,
    qrDataUrl: attempt.status === 'pending' || attempt.status === 'scanned' ? attempt.qrDataUrl : null,
    error: attempt.error,
    nickname: attempt.nickname,
    storageState: attempt.status === 'confirmed' ? attempt.storageState : null,
  }
}
