import { studioRemoteImageUrlSchema, type TweetSource } from '@redscope/contracts'

const imageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])

/**
 * Resolve the original X handle used for the source watermark.
 * @param source Parsed tweet metadata; a manual source may not have an author field.
 * @returns A handle without @, or an empty string if the author cannot be determined or the source is not an X post.
 * @remarks Prefers the fetched author and falls back to the post URL. No side effects.
 */
export function referenceAuthor(source: TweetSource): string {
  // 只有 X 推文带原图，也只有它需要原作者 X 账号水印
  if (source.kind !== 'x') return ''
  const author = source.author.trim().replace(/^@/, '')
  if (/^[A-Za-z0-9_]{1,50}$/.test(author)) return author
  try { return new URL(source.url).pathname.match(/^\/([A-Za-z0-9_]{1,50})\/status\//)?.[1] ?? '' } catch { return '' }
}

/**
 * Create a same-origin image URL for safe browser preview and canvas export.
 * @param url X media URL (HTTPS pbs.twimg.com/media) or GitHub repository image (raw/user-images githubusercontent, bitmap formats).
 * @returns Authenticated API image proxy path with an encoded original URL.
 * @throws Error for an unsupported image URL. No requests or other side effects.
 */
export function studioImageProxyUrl(url: string): string {
  if (!studioRemoteImageUrlSchema.safeParse(url).success) throw new Error('原图链接格式不正确')
  return `/api/studio/image?url=${encodeURIComponent(url)}`
}

/**
 * Download an original reference image through the app's authenticated image proxy.
 * @param url Validated X media URL.
 * @returns Original image Blob; pixels and attribution are not changed.
 * @throws Error for invalid links, HTTP failures, unsupported formats or files over 8 MB.
 * @remarks Makes one same-origin request, avoiding X CDN canvas CORS restrictions.
 */
export async function fetchReferenceImage(url: string): Promise<Blob> {
  const response = await fetch(studioImageProxyUrl(url))
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(body?.error || `原图下载失败（HTTP ${response.status}）`)
  }
  const blob = await response.blob()
  if (!imageTypes.has(blob.type) || !blob.size) throw new Error('原图不是支持的图片格式或内容为空')
  if (blob.size > 8 * 1024 * 1024) throw new Error('原图超过 8 MB')
  return blob
}

/**
 * Add a source-author watermark to an original image without resizing or cropping it.
 * @param image Downloaded JPEG/PNG/GIF/WebP Blob; animated files export their first frame.
 * @param author Original X handle, optionally starting with @.
 * @returns PNG bytes at the original decoded dimensions, labeled 来源 X · @handle.
 * @throws Error for an invalid author, failed image/canvas decoding, oversized dimensions,
 * an image too narrow for attribution, or failed PNG encoding.
 * @remarks Uses browser image decoding, fonts and an off-screen canvas; no AI calls.
 */
export async function watermarkReferenceImage(image: Blob, author: string): Promise<Uint8Array> {
  const handle = author.trim().replace(/^@/, '')
  if (!/^[A-Za-z0-9_]{1,50}$/.test(handle)) throw new Error('请填写原推文作者的 X 账号后添加水印')
  if (!imageTypes.has(image.type) || !image.size) throw new Error('原图不是支持的图片格式或内容为空')
  if (image.size > 8 * 1024 * 1024) throw new Error('原图超过 8 MB')
  if (typeof createImageBitmap !== 'function') throw new Error('浏览器不支持图片水印导出')
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(image) } catch { throw new Error('原图无法解码，请检查图片文件') }
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 24_000_000) throw new Error('原图尺寸无效或超过 2400 万像素，请提供更小的图片')
    if (document.fonts) await document.fonts.ready
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width; canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('浏览器不支持图片水印导出')
    context.drawImage(bitmap, 0, 0)
    const label = `来源 X · @${handle}`
    const margin = Math.max(4, Math.round(Math.min(canvas.width, canvas.height) * 0.018))
    let fontSize = Math.max(10, Math.min(36, Math.round(Math.min(canvas.width, canvas.height) * 0.025)))
    let padding: number; let width: number
    do {
      context.font = `${fontSize}px sans-serif`
      padding = Math.ceil(fontSize * 0.6)
      width = context.measureText(label).width + padding * 2
      if (width <= canvas.width - margin * 2 || fontSize <= 10) break
      fontSize--
    } while (true)
    const height = Math.ceil(fontSize * 1.8)
    if (width > canvas.width - margin * 2 || height > canvas.height - margin * 2) throw new Error('原图尺寸过小，无法完整显示作者水印')
    const x = canvas.width - width - margin; const y = canvas.height - height - margin
    context.fillStyle = 'rgba(0, 0, 0, 0.65)'; context.fillRect(x, y, width, height)
    context.fillStyle = '#ffffff'; context.textBaseline = 'middle'; context.fillText(label, x + padding, y + height / 2)
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('水印 PNG 导出失败')), 'image/png'))
    return new Uint8Array(await blob.arrayBuffer())
  } finally { bitmap.close() }
}
