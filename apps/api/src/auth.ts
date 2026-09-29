import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Context, MiddlewareHandler } from 'hono'

// 工作台登录态：无状态 HMAC 签名会话，签名密钥与登录凭据都由环境变量配置。
// token 形如 `<base64url(payload)>.<base64url(hmac-sha256(payload))>`，payload 内含过期时间，
// 服务重启不丢失登录态，也不依赖数据库会话表。

export const SESSION_COOKIE = 'redscope_session'
const SESSION_MAX_AGE = 60 * 60 * 24 * 7 // 7 天

export type SessionUser = {
  username: string
  name: string
}

// 先各自哈希到固定长度再比较，长度差异不会造成可观测的时序差异
function safeEqual(left: string, right: string) {
  const a = createHash('sha256').update(left).digest()
  const b = createHash('sha256').update(right).digest()
  return timingSafeEqual(a, b)
}

function secret() {
  // 生产环境务必通过 APP_SESSION_SECRET 配置一个足够随机的密钥
  return process.env.APP_SESSION_SECRET ?? 'redscope-dev-session-secret-change-me'
}

function sign(payload: string) {
  return createHmac('sha256', secret()).update(payload).digest('base64url')
}

function issueSession(user: SessionUser) {
  const payload = Buffer.from(
    JSON.stringify({ ...user, exp: Date.now() + SESSION_MAX_AGE * 1000 }),
  ).toString('base64url')
  return `${payload}.${sign(payload)}`
}

function readSession(token: string): SessionUser | null {
  const dot = token.indexOf('.')
  if (dot === -1) return null
  const payload = token.slice(0, dot)
  const signature = token.slice(dot + 1)
  if (!safeEqual(signature, sign(payload))) return null
  try {
    const data = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as SessionUser & { exp?: unknown }
    if (
      typeof data.username !== 'string' ||
      typeof data.name !== 'string' ||
      typeof data.exp !== 'number' ||
      data.exp <= Date.now()
    ) {
      return null
    }
    return { username: data.username, name: data.name }
  } catch {
    return null
  }
}

export function credentials() {
  return {
    username: process.env.APP_ACCESS_USERNAME ?? 'admin',
    password: process.env.APP_ACCESS_PASSWORD ?? 'redscope',
    name: process.env.APP_ACCESS_NAME ?? '管理员',
  }
}

export function verifyCredentials(username: string, password: string): SessionUser | null {
  const expected = credentials()
  if (!safeEqual(username, expected.username) || !safeEqual(password, expected.password)) {
    return null
  }
  return { username: expected.username, name: expected.name }
}

export function setSessionCookie(context: Context, user: SessionUser) {
  // 浏览器只和 Next.js 同源通信，API 看不到对外的协议，因此 Secure 由部署方显式配置；
  // 默认关闭，保证 http://localhost 本地/内网也能正常登录。生产 HTTPS 环境设 APP_COOKIE_SECURE=true。
  setCookie(context, SESSION_COOKIE, issueSession(user), {
    httpOnly: true,
    sameSite: "Lax",
    secure: process.env.APP_COOKIE_SECURE === "true",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export function clearSessionCookie(context: Context) {
  deleteCookie(context, SESSION_COOKIE, { path: '/' })
}

export function getSessionUser(context: Context): SessionUser | null {
  const token = getCookie(context, SESSION_COOKIE)
  return token ? readSession(token) : null
}

// 不需要登录也能访问的路径（健康检查与登录相关接口）
const publicPaths = new Set([
  '/api/health',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/session',
])

export const authGuard: MiddlewareHandler = async (context, next) => {
  if (context.req.method === 'OPTIONS') return next()
  if (publicPaths.has(context.req.path)) return next()
  if (!getSessionUser(context)) {
    return context.json({ error: '未登录或会话已过期' }, 401)
  }
  await next()
}
