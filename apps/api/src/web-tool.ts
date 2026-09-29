export const webPageTool = {
  type: 'function',
  function: {
    name: 'curl_web_page',
    description: '读取用户在对话中明确提供的公开 HTTP/HTTPS 网页 URL，返回网页标题和正文。不得猜测 URL，也不能执行任意 curl 命令。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '用户提供的完整 http:// 或 https:// 网页链接' },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
} as const

export function userProvidedUrls(messages: Array<{ role: string; content: string }>) {
  const urls = new Set<string>()
  for (const message of messages) {
    if (message.role !== 'user') continue
    for (const match of message.content.matchAll(/https?:\/\/[^\s<>"']+/g)) {
      const raw = match[0].replace(/[),.;。，；）]+$/, '')
      try {
        urls.add(new URL(raw).href)
      } catch { /* an invalid URL is not a fetch permission */ }
    }
  }
  return urls
}

export async function curlWebPage(url: string, allowedUrls: Set<string>, signal: AbortSignal) {
  let normalized: string
  try {
    normalized = new URL(url).href
  } catch {
    return { error: '请提供完整、有效的网页 URL' }
  }
  if (!allowedUrls.has(normalized)) return { error: '只能读取用户在对话中明确提供的网页 URL' }
  const sandboxUrl = process.env.WEB_SANDBOX_URL
  if (!sandboxUrl) return { error: '网页读取沙箱尚未配置' }

  try {
    const response = await fetch(`${sandboxUrl}/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: normalized }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(16_000)]),
    })
    const payload = await response.json() as { url?: unknown; title?: unknown; content?: unknown; error?: unknown }
    if (!response.ok) return { error: typeof payload.error === 'string' ? payload.error : '网页抓取失败' }
    if (typeof payload.url !== 'string' || typeof payload.title !== 'string' || typeof payload.content !== 'string') {
      return { error: '网页沙箱返回格式不正确' }
    }
    return { url: payload.url, title: payload.title.slice(0, 240), content: payload.content.slice(0, 16_000) }
  } catch (cause) {
    if (signal.aborted) throw cause
    return { error: '网页沙箱暂时无法访问，请稍后重试' }
  }
}
