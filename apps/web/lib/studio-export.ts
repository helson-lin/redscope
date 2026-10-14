import { studioDraftSchema, studioPlaceholderPattern, studioPublicationCopySchema, studioSourceKindLabels, type StudioCopy, type StudioDraft, type StudioSource } from '@redscope/contracts'
import { renderStudioCards } from './studio-cards'
import { fetchReferenceImage, referenceAuthor, watermarkReferenceImage } from './studio-reference-images'

export type ArchiveFile = { name: string; bytes: Uint8Array }

/**
 * Describe publication field issues while keeping analysis and editable drafts intact.
 * @param copy Draft copy, including any current user edits.
 * @returns Specific title/body/topic problems, including unfilled 【待补充：…】 placeholders; empty when publication limits pass.
 * @remarks Does not modify content, truncate text or validate unpublished analysis. No side effects.
 */
export function studioPublicationProblems(copy: StudioCopy): string[] {
  const placeholders = (['title', 'body'] as const).flatMap((key) => {
    const count = copy[key].match(studioPlaceholderPattern)?.length ?? 0
    return count ? [`${key === 'title' ? '标题' : '正文'}还有 ${count} 处【待补充】需要填写真实信息`] : []
  })
  const result = studioPublicationCopySchema.safeParse(copy)
  if (result.success) return placeholders
  const labels: Record<string, string> = { title: '标题', body: '正文', tags: '话题' }
  return result.error.issues.map((issue) => {
    const label = issue.path.map((part) => typeof part === 'number' ? `第 ${part + 1} 项` : labels[String(part)] ?? String(part)).join(' / ')
    const value = issue.path.reduce<unknown>((current, part) => current && typeof current === 'object' ? (current as Record<PropertyKey, unknown>)[part] : undefined, copy)
    if (issue.code === 'too_big') return `${label}超过 ${String(issue.maximum)} ${typeof value === 'string' ? `字符（当前 ${value.length}）` : '项'}`
    if (issue.code === 'too_small') return `${label}为空或数量不足`
    return `${label}格式不正确`
  }).concat(placeholders)
}

/**
 * 生成发布文案末尾的来源署名。
 * @param source 草稿素材。
 * @returns X 推文为「来源：@作者」+ 链接；GitHub 为「来源：GitHub · 仓库」+ 链接；网页为「来源：标题或域名」+ 链接；
 * 标记为自己作品（ownWork），或没有来源链接（粘贴文本、选题）时返回空字符串，不加署名。
 */
export function sourceAttribution(source: StudioSource): string {
  if (source.ownWork || !source.url) return ''
  const author = referenceAuthor(source)
  const label = source.kind === 'x' ? (author ? `@${author}` : source.author)
    : source.kind === 'github' ? `GitHub · ${source.title || source.author}`
    : source.title || source.author
  return `来源：${label}\n${source.url}`
}

/**
 * Format editable copy for publication with topics and source attribution.
 * @param draft Schema-valid draft, including any user edits.
 * @returns Plain text within a conservative 1,000-character body budget.
 * @throws Error naming invalid publication fields or overlong combined body. No side effects.
 */
export function publicationText(draft: StudioDraft): string {
  const result = studioDraftSchema.safeParse(draft)
  if (!result.success) throw new Error('请检查标题、正文和话题的长度与格式，空字段不能导出')
  const parsed = result.data
  const problems = studioPublicationProblems(parsed.copy)
  if (problems.length) throw new Error(`草稿需要调整后才能导出：${problems.join('；')}`)
  const attribution = sourceAttribution(parsed.source)
  const body = `${parsed.copy.body}\n\n${parsed.copy.tags.map((tag) => `#${tag}`).join(' ')}${attribution ? `\n\n${attribution}` : ''}`
  if ([...body].length > 1000) throw new Error('正文、话题与来源合计超过 1000 字，请缩短后导出')
  return `${parsed.copy.title}\n\n${body}`
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const value of bytes) {
    crc ^= value
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * Build a standards-compatible uncompressed ZIP, keeping PNG bytes lossless.
 * @param files Flat, unique UTF-8 file names and byte contents (maximum 100 files/100 MB).
 * @returns Archive bytes containing local headers, a central directory and EOCD.
 * @throws Error for invalid paths, duplicate names or oversized input. No side effects.
 */
export function createStudioZip(files: ArchiveFile[]): Uint8Array {
  if (!files.length || files.length > 100) throw new Error('导出文件数量无效')
  const names = new Set<string>()
  let size = 0
  for (const file of files) {
    if (!file.name || /[\/\\\x00]/.test(file.name) || file.name === '.' || file.name === '..' || names.has(file.name) || new TextEncoder().encode(file.name).length > 65535) throw new Error('导出文件名无效或重复')
    names.add(file.name); size += file.bytes.length
  }
  if (size > 100 * 1024 * 1024) throw new Error('发布包超过 100 MB')
  const chunks: Uint8Array[] = []; const central: Uint8Array[] = []; let offset = 0
  for (const file of files) {
    const name = new TextEncoder().encode(file.name)
    const checksum = crc32(file.bytes)
    const header = new Uint8Array(30 + name.length); const h = new DataView(header.buffer)
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true)
    h.setUint16(12, 33, true); h.setUint32(14, checksum, true); h.setUint32(18, file.bytes.length, true); h.setUint32(22, file.bytes.length, true); h.setUint16(26, name.length, true); header.set(name, 30)
    const record = new Uint8Array(46 + name.length); const r = new DataView(record.buffer)
    r.setUint32(0, 0x02014b50, true); r.setUint16(4, 20, true); r.setUint16(6, 20, true); r.setUint16(8, 0x800, true); r.setUint16(14, 33, true)
    r.setUint32(16, checksum, true); r.setUint32(20, file.bytes.length, true); r.setUint32(24, file.bytes.length, true); r.setUint16(28, name.length, true); r.setUint32(42, offset, true); record.set(name, 46)
    chunks.push(header, file.bytes); central.push(record); offset += header.length + file.bytes.length
  }
  const centralSize = central.reduce((sum, item) => sum + item.length, 0)
  const end = new Uint8Array(22); const e = new DataView(end.buffer)
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, centralSize, true); e.setUint32(16, offset, true)
  const result = new Uint8Array(offset + centralSize + end.length)
  let position = 0
  for (const chunk of [...chunks, ...central, end]) { result.set(chunk, position); position += chunk.length }
  return result
}

export type PublicationBundleOptions = {
  images?: string[]
  watermark?: boolean
  author?: string
  /** 草稿有封面与卡片时是否导出它们，默认 true。 */
  includeCards?: boolean
}

/**
 * Build a publication bundle from edited copy and selected original reference images.
 * @param draft Validated source and editable copy.
 * @param options Optional subset of source images, watermark toggle (default true)
 * and original-author handle (defaults to the fetched author or source URL).
 * @returns ZIP with text, editable JSON, source notes, then numbered cover and card PNGs (when the draft
 * has cards and includeCards is not false), followed by numbered reference images.
 * @throws Error for invalid publication fields, foreign image selections, download or
 * watermark failures. No images are exported when options.images is an empty array.
 * @remarks Downloads only source images through the authenticated proxy. Watermarks
 * are rendered locally as PNG; disabling them preserves the original image bytes.
 */
export async function buildPublicationBundle(draft: StudioDraft, options: PublicationBundleOptions = {}): Promise<Uint8Array> {
  const text = publicationText(draft)
  const images = [...new Set(options.images ?? draft.source.images)]
  if (images.some((url) => !draft.source.images.includes(url))) throw new Error('只能导出当前推文的原图')
  const watermark = options.watermark !== false
  const author = options.author ?? referenceAuthor(draft.source)
  if (images.length && watermark && !/^[A-Za-z0-9_]{1,50}$/.test(author.trim().replace(/^@/, ''))) throw new Error('请填写原推文作者的 X 账号后添加水印')
  const encode = (value: string) => new TextEncoder().encode(value)
  const files: ArchiveFile[] = [
    { name: '小红书文案.txt', bytes: encode(text) },
    { name: '草稿.json', bytes: encode(JSON.stringify(draft, null, 2)) },
    { name: '来源与说明.txt', bytes: encode(`素材类型：${studioSourceKindLabels[draft.source.kind]}\n来源：${draft.source.url || '手动提供'}\n作者：${draft.source.author}${draft.source.title ? `\n标题：${draft.source.title}` : ''}${draft.source.ownWork ? '\n自己的作品：是（文案不加来源署名）' : ''}\n原文：${draft.source.text}\n\n${draft.source.warnings.join('\n')}${(draft.source.references ?? []).length ? `\n\n参考资料：\n${draft.source.references.map((reference, index) => `[${index + 1}] ${reference.title} ${reference.url}`).join('\n')}` : ''}${(draft.copy.factChecks ?? []).length ? `\n\n发布前请核对：\n${draft.copy.factChecks.map((item) => `- ${item}`).join('\n')}` : ''}\n图片分析：${draft.imageMode === 'vision' ? '视觉模型已分析原图' : '未分析原图，仅依据正文'}\n参考图数量：${images.length}\n水印：${watermark && images.length ? `来源 X · @${author.trim().replace(/^@/, '')}` : '未添加'}\n\n原图链接：\n${images.join('\n')}\n\n发布方式：按需上传参考图，复制文案，在创作者中心确认发布。`) },
  ]
  const cardImages = draft.cards && options.includeCards !== false ? await renderStudioCards(draft.cards, draft.cardTheme) : []
  for (const [index, image] of cardImages.entries()) {
    files.push({ name: `${String(index + 1).padStart(2, '0')}-${index === 0 ? '封面' : `卡片${index}`}.png`, bytes: new Uint8Array(await image.arrayBuffer()) })
  }
  for (const [index, url] of images.entries()) {
    const image = await fetchReferenceImage(url)
    const bytes = watermark ? await watermarkReferenceImage(image, author) : new Uint8Array(await image.arrayBuffer())
    const extension = watermark ? 'png' : ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' }[image.type] ?? 'png')
    files.push({ name: `${String(cardImages.length + index + 1).padStart(2, '0')}-参考图.${extension}`, bytes })
  }
  return createStudioZip(files)
}
