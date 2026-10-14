import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { chromium as stealthChromium } from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'

// 反检测补丁：隐藏 navigator.webdriver、修正 chrome runtime / WebGL / plugins 等指纹
stealthChromium.use(StealthPlugin())

export const creatorOrigin = 'https://creator.xiaohongshu.com'

let browserPromise: Promise<Browser> | null = null

// 整个进程共用一个 Chromium，每次登录或导出用独立的 context，互不共享 Cookie。
export function getBrowser() {
  browserPromise ??= stealthChromium
    .launch({
      args: [
        '--disable-dev-shm-usage',
        '--disable-blink-features=AutomationControlled',
      ],
    })
    .then((browser) => {
      browser.on('disconnected', () => { browserPromise = null })
      return browser
    })
  return browserPromise
}

// 视口在基准值附近做小幅抖动，避免所有会话都是完全相同的分辨率
function jitterViewport() {
  return {
    width: 1440 + Math.floor(Math.random() * 21) - 10, // 1430 ~ 1450
    height: 900 + Math.floor(Math.random() * 17) - 8, // 892 ~ 908
  }
}

/**
 * 判断浏览器请求是否需要拦截。创作者中心登录页会加载背景视频，在 Apple Silicon（M4）上的 ARM Linux 容器里，
 * Chromium 解码这些视频时会执行容器不支持的指令（SIGILL），导致整个页面崩溃；worker 用不到视频，直接拦截。
 * @param resourceType Playwright 的请求资源类型，例如 document、image、media。
 * @returns 视频和音频（media）返回 true，其余返回 false。
 */
export function shouldBlockRequest(resourceType: string): boolean {
  return resourceType === 'media'
}

export async function newCreatorContext(storageState?: string): Promise<BrowserContext> {
  const browser = await getBrowser()
  const context = await browser.newContext({
    storageState: storageState ? JSON.parse(storageState) : undefined,
    viewport: jitterViewport(),
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    acceptDownloads: true,
  })
  await context.route('**/*', (route) => shouldBlockRequest(route.request().resourceType()) ? route.abort() : route.fallback())
  return context
}

// 拟人化随机延迟：所有固定 sleep 都改为区间内取随机值，避免请求节奏呈机器特征
export function randomDelay(minMs: number, maxMs: number) {
  const ms = Math.floor(minMs + Math.random() * (maxMs - minMs))
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

export async function gotoCreator(page: Page, path: string) {
  await page.goto(`${creatorOrigin}${path}`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
  // 页面加载后停留一小会儿再操作，模拟人读完页面
  await randomDelay(500, 1_500)
}

export function isLoginUrl(url: string) {
  return new URL(url).pathname.startsWith('/login')
}

export type Blocker = 'login_required' | { reason: string } | null

// 页面被重定向到登录页 = 会话失效；出现验证码弹层 = 需要人工处理，不做任何绕过。
export async function detectBlocker(page: Page): Promise<Blocker> {
  if (isLoginUrl(page.url())) return 'login_required'
  const captcha = page.locator('[class*="captcha" i]:visible, iframe[src*="captcha" i]')
  if (await captcha.count()) return { reason: '小红书要求完成安全验证，请在浏览器中登录创作者中心处理后重新扫码' }
  return null
}
