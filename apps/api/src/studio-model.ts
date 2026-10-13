// 内容工坊调用模型的公共部分：模型配置解析、带上限的请求和错误转换。

/**
 * 发起带体积上限（2 MB）和超时（默认 20 秒）的 JSON 请求，不跟随重定向。
 * @param url 请求地址。
 * @param init fetch 参数；未提供 signal 时使用 20 秒超时。
 * @returns 解析后的 JSON。
 * @throws Error 非 2xx（附带 status 属性）、响应为空、超过 2 MB 或不是合法 JSON 时。
 */
export async function readJson(url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, redirect: 'error', signal: init.signal ?? AbortSignal.timeout(20000) })
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw Object.assign(new Error(`上游请求失败（${response.status}）`), { status: response.status })
  }
  if (!response.body) throw new Error('上游响应为空')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let size = 0; let body = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > 2_000_000) throw new Error('上游响应过大')
      body += decoder.decode(value, { stream: true })
    }
    body += decoder.decode()
    return JSON.parse(body)
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
}

/**
 * 把模型服务请求失败转换成面向用户的中文错误，不泄露上游返回内容。
 * @param error readJson 抛出的错误。
 * @param vision 是否为图片分析请求，决定错误措辞。
 * @returns 可直接展示的 Error。
 */
export function completionFailure(error: unknown, vision: boolean): Error {
  const failure = error as { status?: number; name?: string; cause?: { code?: string } } | null
  const label = vision ? '图片分析请求失败' : '内容生成服务请求失败'
  const suffix = vision ? '本次没有生成文字替代稿。' : '请检查模型配置后重试。'
  if (failure?.status) {
    const advice: Record<number, string> = {
      400: '模型拒绝了请求，请检查模型名称、图片格式及请求参数。',
      401: '模型服务认证失败，请检查 API Key。',
      402: '模型服务余额不足，请检查账户余额。',
      403: '模型访问被拒绝，请检查账号权限。',
      404: '模型或接口不存在，请检查模型名称和服务地址。',
      429: '模型服务限流，请稍后重试。',
    }
    return new Error(`${label}（HTTP ${failure.status}）：${advice[failure.status] ?? '上游模型服务暂时不可用，请稍后重试。'}${suffix}`)
  }
  if (['TimeoutError', 'AbortError'].includes(failure?.name ?? '')) return new Error(`${vision ? '图片分析' : '内容生成'}请求超时，请稍后重试。${suffix}`)
  if (failure?.cause?.code === 'ENOTFOUND') return new Error(`${label}：无法解析模型服务地址，请检查网络和 DNS。${suffix}`)
  return new Error(`${label}，请检查模型服务网络后重试。${suffix}`)
}

/**
 * 解析内容工坊使用的文本模型配置：配置了 CONTENT_AI_API_KEY 时使用 OpenAI 兼容服务，否则使用 DeepSeek。
 * @returns key（可能为空字符串，调用方需检查）、去掉末尾斜杠的 endpoint、文本模型名和是否为兼容服务。
 */
export function studioTextModel() {
  const compatible = Boolean(process.env.CONTENT_AI_API_KEY)
  return {
    key: process.env.CONTENT_AI_API_KEY || process.env.DEEPSEEK_API_KEY || '',
    endpoint: (compatible ? (process.env.CONTENT_AI_BASE_URL || 'https://api.openai.com/v1') : 'https://api.deepseek.com').replace(/\/$/, ''),
    model: compatible ? (process.env.CONTENT_AI_MODEL || 'gpt-4.1-mini') : 'deepseek-chat',
    compatible,
  }
}
