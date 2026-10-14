import { createHash } from 'node:crypto'
import { studioGithubImageUrlSchema, studioSourceSchema, type StudioSource } from '@redscope/contracts'
import { curlWebPage } from './web-tool.ts'

// 推文以外的素材来源。只读取文字，不读取图片；读取结果统一成 StudioSource，交给同一个生成流程。

/** 素材正文的总长度上限，与 studioSourceSchema.text 一致。 */
export const maxSourceText = 16000

function shortHash(value: string) {
  return createHash('sha256').update(value).digest('hex').slice(0, 16)
}

/**
 * 校验 GitHub 仓库链接并解析出仓库与可选的 Release 标签。
 * @param value 用户填写的链接，支持仓库首页、子路径、`/releases/tag/<tag>` 与 `/releases/latest`。
 * @returns owner、repo、release（标签名、'latest' 或 null）和规范化后的链接；不发起任何请求。
 * @throws Error 不是 https://github.com/<owner>/<repo> 形式的链接时。
 */
export function parseGithubUrl(value: string) {
  let url: URL
  try { url = new URL(value.trim()) } catch { throw new Error('请输入完整的 GitHub 仓库链接') }
  const match = url.pathname.match(/^\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/(.*))?\/?$/)
  if (url.protocol !== 'https:' || !['github.com', 'www.github.com'].includes(url.hostname) || url.username || url.password || (url.port && url.port !== '443') || !match) {
    throw new Error('仅支持 https://github.com/用户名/仓库名 形式的链接')
  }
  const [, owner, repo, rest = ''] = match
  if (repo === '.' || repo === '..') throw new Error('仅支持 https://github.com/用户名/仓库名 形式的链接')
  const tag = rest.match(/^releases\/tag\/([^/]{1,100})\/?$/)?.[1]
  const release = tag ? decodeURIComponent(tag) : /^releases\/latest\/?$/.test(rest) ? 'latest' : null
  const base = `https://github.com/${owner}/${repo}`
  return {
    owner,
    repo,
    release,
    url: release === null ? base : release === 'latest' ? `${base}/releases/latest` : `${base}/releases/tag/${encodeURIComponent(release)}`,
  }
}

/**
 * 请求 GitHub REST API（api.github.com），配置了 GITHUB_TOKEN 时带上令牌；15 秒超时，不跟随重定向。
 * @param path 以 / 开头的接口路径（可带查询参数）。
 * @param accept Accept 请求头，例如 application/vnd.github+json。
 * @returns 响应正文；404 时返回 null。
 * @throws Error 触发频率限制（403/429）、其他非 2xx 状态或响应超过 2 MB 时。
 */
export async function githubRequest(path: string, accept: string) {
  const headers: Record<string, string> = { Accept: accept, 'User-Agent': 'RedScope', 'X-GitHub-Api-Version': '2022-11-28' }
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const response = await fetch(`https://api.github.com${path}`, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (response.status === 404) { await response.body?.cancel().catch(() => undefined); return null }
  if (response.status === 403 || response.status === 429) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('触发了 GitHub 访问频率限制，请稍后重试，或在服务端配置 GITHUB_TOKEN。')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error(`GitHub 接口请求失败（HTTP ${response.status}），请稍后重试。`)
  }
  const length = Number(response.headers.get('content-length'))
  if (length > 2_000_000) { await response.body?.cancel().catch(() => undefined); throw new Error('GitHub 返回内容过大') }
  const text = await response.text()
  if (text.length > 2_000_000) throw new Error('GitHub 返回内容过大')
  return text
}

function cleanMarkdown(markdown: string) {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 从 README 中提取的配图候选上限。 */
export const maxReadmeImages = 8

/**
 * 从 README 中提取可以放进卡片的截图：相对路径按仓库分支解析为 raw.githubusercontent.com 地址，
 * github.com 上的 blob/raw 链接转换为对应的原始文件地址；徽章、SVG、data URI 和其他域名的图片会被排除。
 * @param markdown README 原文（Markdown 或内嵌 HTML）。
 * @param owner 仓库所有者。
 * @param repo 仓库名。
 * @param ref 分支或标签，通常是默认分支。
 * @returns 去重后的图片地址，按出现顺序，最多 maxReadmeImages 个，均满足 studioGithubImageUrlSchema。
 */
export function extractReadmeImages(markdown: string, owner: string, repo: string, ref: string): string[] {
  const sources = [
    ...[...markdown.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g)].map((match) => ({ index: match.index ?? 0, src: match[1] })),
    ...[...markdown.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)].map((match) => ({ index: match.index ?? 0, src: match[1] })),
  ].sort((a, b) => a.index - b.index)
  const base = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/`
  const results: string[] = []
  for (const { src } of sources) {
    if (results.length >= maxReadmeImages) break
    let resolved: string | null = null
    if (/^https?:\/\//i.test(src)) {
      const url = (() => { try { return new URL(src) } catch { return null } })()
      if (!url) continue
      const blob = url.hostname === 'github.com' ? url.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/) : null
      resolved = blob ? `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}` : url.href
    } else if (!/^(data:|mailto:|#)/i.test(src)) {
      // 路径中格式错误的 % 编码只跳过这一张图，不影响其余素材
      let path: string
      try { path = src.replace(/^\.?\//, '').split('/').map((part) => encodeURIComponent(decodeURIComponent(part))).join('/') } catch { continue }
      if (path.split('/').includes('..')) continue
      resolved = base + path
    }
    if (resolved && studioGithubImageUrlSchema.safeParse(resolved).success && !/badge/i.test(resolved) && !results.includes(resolved)) results.push(resolved)
  }
  return results
}

type GithubRepo = { default_branch?: string; full_name?: string; description?: string | null; stargazers_count?: number; language?: string | null; homepage?: string | null; topics?: string[]; archived?: boolean }
type GithubRelease = { name?: string | null; tag_name?: string; published_at?: string | null; body?: string | null }

/**
 * 通过 GitHub REST API 读取仓库简介、README 和（可选的）Release 说明，整理成素材。
 * @param value GitHub 链接，格式见 parseGithubUrl。
 * @returns kind 为 github 的素材；README 过长时截断并在 warnings 中说明；README 中的截图作为 cardImages 供卡片配图使用。
 * @throws Error 链接格式不正确、仓库不存在或为私有、触发频率限制、接口失败，或仓库没有任何可用文字时。
 * @remarks 只请求 api.github.com，配置了 GITHUB_TOKEN 时带上令牌；不读取代码与图片。
 */
export async function readGithubSource(value: string): Promise<StudioSource> {
  const link = parseGithubUrl(value)
  const base = `/repos/${link.owner}/${link.repo}`
  const repoText = await githubRequest(base, 'application/vnd.github+json')
  if (repoText === null) throw new Error('仓库不存在或为私有仓库，目前只支持公开仓库。')
  const repo = JSON.parse(repoText) as GithubRepo
  const [readme, releaseText] = await Promise.all([
    githubRequest(`${base}/readme`, 'application/vnd.github.raw'),
    link.release === null ? Promise.resolve(null)
      : githubRequest(link.release === 'latest' ? `${base}/releases/latest` : `${base}/releases/tags/${encodeURIComponent(link.release)}`, 'application/vnd.github+json'),
  ])
  const release = releaseText === null ? null : JSON.parse(releaseText) as GithubRelease
  const warnings = ['只读取仓库简介、README 与 Release 说明，不读取代码；README 中的截图只作为卡片配图候选，不交给模型分析。']
  if (link.release !== null && !release) warnings.push(link.release === 'latest' ? '仓库还没有发布任何 Release。' : `没有找到 Release「${link.release}」。`)
  if (repo.archived) warnings.push('该仓库已归档，不再维护。')

  const header = [
    `仓库：${repo.full_name ?? `${link.owner}/${link.repo}`}${typeof repo.stargazers_count === 'number' ? `（★ ${repo.stargazers_count}）` : ''}${repo.language ? `，主要语言 ${repo.language}` : ''}`,
    ...(repo.description ? [`简介：${repo.description}`] : []),
    ...(repo.homepage ? [`主页：${repo.homepage}`] : []),
    ...(repo.topics?.length ? [`话题：${repo.topics.join('、')}`] : []),
  ]
  if (release) {
    const meta = [release.tag_name, release.published_at ? `发布于 ${release.published_at.slice(0, 10)}` : ''].filter(Boolean).join('，')
    header.push('', `Release：${release.name || release.tag_name || '未命名'}${meta ? `（${meta}）` : ''}`)
    if (release.body?.trim()) header.push(cleanMarkdown(release.body))
  }
  let text = header.join('\n')
  const readmeText = readme ? cleanMarkdown(readme) : ''
  if (readmeText) {
    const room = maxSourceText - text.length - 12
    if (room > 200) {
      if (readmeText.length > room) warnings.push('README 较长，只读取了前面部分。')
      text += `\n\nREADME：\n${readmeText.slice(0, room)}`
    }
  } else warnings.push('仓库没有 README。')
  const cardImages = readme ? extractReadmeImages(readme, link.owner, link.repo, repo.default_branch || 'HEAD') : []
  if (!repo.description && !readmeText && !release?.body?.trim()) throw new Error('仓库没有简介、README 或 Release 说明，无法生成内容。请改用「粘贴文本」手动提供素材。')

  return studioSourceSchema.parse({
    kind: 'github',
    url: link.url,
    id: `${link.owner}-${link.repo}${release?.tag_name ? `-${release.tag_name}` : ''}`.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 200),
    title: `${link.owner}/${link.repo}${release?.tag_name ? ` ${release.tag_name}` : ''}`,
    author: link.owner,
    text: text.slice(0, maxSourceText),
    images: [],
    cardImages,
    mode: 'api',
    warnings,
  })
}

/**
 * 通过隔离的网页沙箱读取公开网页正文。
 * @param value 用户填写的 http/https 网页链接。
 * @returns kind 为 web 的素材，作者为网站域名。
 * @throws Error 链接格式不正确、沙箱未配置或不可用、抓取失败，或网页没有可读正文时；错误信息会建议改用「粘贴文本」。
 * @remarks 实际请求由 WEB_SANDBOX_URL 指向的沙箱完成（含公网地址校验与重定向限制），本服务不直接访问该网页。
 */
export async function readWebSource(value: string): Promise<StudioSource> {
  let url: URL
  try { url = new URL(value.trim()) } catch { throw new Error('请输入完整的网页链接') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('仅支持 http:// 或 https:// 的公开网页链接')
  const result = await curlWebPage(url.href, new Set([url.href]), AbortSignal.timeout(20000))
  if ('error' in result) throw new Error(`网页读取失败：${result.error}。可以改用「粘贴文本」手动提供正文。`)
  const text = result.content.trim()
  if (text.length < 50) throw new Error('没有读取到足够的网页正文（可能需要登录或由脚本渲染）。可以改用「粘贴文本」手动提供正文。')
  const finalUrl = (() => { try { return new URL(result.url).href } catch { return url.href } })()
  return studioSourceSchema.parse({
    kind: 'web',
    url: finalUrl.slice(0, 500),
    id: `web-${shortHash(finalUrl)}`,
    title: result.title.slice(0, 300),
    author: new URL(finalUrl).hostname,
    text: text.slice(0, maxSourceText),
    images: [],
    mode: 'public',
    warnings: ['只读取网页正文文字，不读取图片、视频和评论。'],
  })
}

/**
 * 把选题说明整理成素材。选题只决定写什么，不提供事实；生成时由模型用通用知识写完整内容并列出需要核对的说法。
 * @param input.text 选题说明（标题、内容支柱、切入角度、理由等），必填。
 * @returns kind 为 topic 的素材，标题取说明第一行（去掉「选题：」前缀），没有来源链接。
 * @throws Error 选题说明为空时。
 */
export function readTopicSource(input: { text: string }): StudioSource {
  const text = input.text.trim()
  if (!text) throw new Error('请填写选题说明')
  const title = text.split('\n')[0].replace(/^选题[：:]\s*/, '').slice(0, 300)
  return studioSourceSchema.parse({
    kind: 'topic',
    url: '',
    id: `topic-${shortHash(text)}`,
    title,
    author: '选题库',
    text: text.slice(0, maxSourceText),
    images: [],
    mode: 'manual',
    warnings: ['按选题生成：发布前请核对「发布前请核对」中列出的说法；需要你本人信息的地方会标成【待补充】，填写后才能导出。'],
  })
}

/**
 * 把手动粘贴的文本整理成素材。
 * @param input.text 素材正文（必填）。
 * @param input.url 可选的来源链接，只用于标注，不会被访问。
 * @returns kind 为 text 的素材。
 * @throws Error 正文为空或来源链接不是 http/https 链接时。
 */
export function readTextSource(input: { text: string; url: string }): StudioSource {
  const text = input.text.trim()
  if (!text) throw new Error('请粘贴素材正文')
  let url = ''
  if (input.url.trim()) {
    try { url = new URL(input.url.trim()).href } catch { throw new Error('来源链接格式不正确') }
    if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('来源链接只支持 http:// 或 https://')
  }
  return studioSourceSchema.parse({
    kind: 'text',
    url: url.slice(0, 500),
    id: `text-${shortHash(text)}`,
    title: '',
    author: url ? new URL(url).hostname : '手动提供',
    text: text.slice(0, maxSourceText),
    images: [],
    mode: 'manual',
    warnings: text.length > maxSourceText ? ['素材较长，只使用了前面部分。'] : [],
  })
}
