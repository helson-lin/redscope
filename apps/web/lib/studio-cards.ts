import { studioCardsSchema, studioPlaceholderPattern, type StudioCard, type StudioCardImage, type StudioCards, type StudioCardTheme, type StudioCover } from '@redscope/contracts'
import { studioImageProxyUrl } from './studio-reference-images'

// 封面与信息卡的模板渲染：固定 3:4 画布，文字由 AI 生成、用户可编辑，画面完全由模板决定。

export const cardWidth = 1080
export const cardHeight = 1440

export type CardThemeColors = { label: string; background: string; foreground: string; muted: string; accent: string; panel: string }

export const cardThemes: Record<StudioCardTheme, CardThemeColors> = {
  paper: { label: '暖白', background: '#FBF7F2', foreground: '#1F1B16', muted: '#7A7068', accent: '#E74B4B', panel: '#FFFFFF' },
  ink: { label: '墨黑', background: '#16171B', foreground: '#F4F1EA', muted: '#A6A29A', accent: '#F2C14E', panel: '#202127' },
  mint: { label: '薄荷', background: '#E9F5EF', foreground: '#123326', muted: '#5D7A6C', accent: '#1F8A5B', panel: '#FFFFFF' },
}

const fontFamily = '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif'
const margin = 96

/** 不能出现在行首的标点（中文避头规则）。 */
const noLineStart = /^[，。！？；：、）」』》】〕…—,.!?;:)\]}%]/

/** 绘制所需的最小 canvas 2D 接口，便于在测试中替换。 */
export type CardContext = Pick<CanvasRenderingContext2D, 'font' | 'fillStyle' | 'textBaseline' | 'measureText' | 'fillText' | 'fillRect' | 'beginPath' | 'arc' | 'fill' | 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'closePath' | 'drawImage' | 'save' | 'restore' | 'clip'>

/** 已解码、可以绘制的配图（ImageBitmap 或已加载的图片元素）。 */
export type CardImage = CanvasImageSource & { width: number; height: number }

type Measure = (text: string) => number

function tokenize(text: string) {
  return text.match(/[A-Za-z0-9_@#%+\-./:]+|\s+|./gu) ?? []
}

/**
 * 按宽度折行：英文单词与数字不拆开（超过一整行时才按字符拆），中文逐字折行，避免标点出现在行首，
 * 也避免最后一行只剩一个汉字（从上一行借一个字）。
 * @param text 要折行的文本，换行符会被当作空格。
 * @param maxWidth 每行最大宽度（像素）。
 * @param measure 测量文本宽度的函数，通常是 canvas 的 measureText。
 * @returns 去掉首尾空白后的各行；空文本返回空数组。
 */
export function wrapText(text: string, maxWidth: number, measure: Measure): string[] {
  const lines: string[] = []
  let line = ''
  const push = () => { if (line.trim()) lines.push(line.trim()); line = '' }
  for (const token of tokenize(text.replace(/\s*\n\s*/g, ' ').trim())) {
    if (/^\s+$/.test(token)) { if (line) line += ' '; continue }
    if (measure(line + token) <= maxWidth) { line += token; continue }
    if (noLineStart.test(token) && line) {
      // 标点挂在上一行末尾，宁可略超宽也不放到下一行开头
      line += token
      continue
    }
    if (measure(token) > maxWidth) {
      for (const char of token) {
        if (measure(line + char) > maxWidth && line) push()
        line += char
      }
      continue
    }
    push()
    line = token
  }
  push()
  // 避免最后一行只剩一个汉字：从上一行借一个字下来（不借标点）
  const last = lines.at(-1)
  const previous = lines.at(-2)
  if (last && previous && [...last].length === 1 && /\p{Script=Han}/u.test(last) && [...previous].length > 2) {
    const chars = [...previous]
    const moved = chars.pop()!
    if (!noLineStart.test(moved)) {
      lines[lines.length - 2] = chars.join('')
      lines[lines.length - 1] = moved + last
    }
  }
  return lines
}

/**
 * 在字号范围内找到能放下文本的最大字号；最小字号仍放不下时截断并以省略号结尾。
 * @param context 用于测量的 canvas 上下文（会修改 font）。
 * @param text 文本。
 * @param options maxWidth、maxLines、字号范围（maxSize 到 minSize，按 step 递减）与字重。
 * @returns 选定的字号与折好的行（行数不超过 maxLines）。
 */
export function fitText(context: Pick<CardContext, 'font' | 'measureText'>, text: string, options: { maxWidth: number; maxLines: number; maxSize: number; minSize: number; weight?: number; step?: number }) {
  const { maxWidth, maxLines, maxSize, minSize, weight = 400, step = 2 } = options
  const measure = (value: string) => context.measureText(value).width
  for (let size = maxSize; ; size -= step) {
    const current = Math.max(size, minSize)
    context.font = `${weight} ${current}px ${fontFamily}`
    const lines = wrapText(text, maxWidth, measure)
    if (lines.length <= maxLines) return { size: current, lines }
    if (current <= minSize) {
      const kept = lines.slice(0, maxLines)
      let last = kept[maxLines - 1]
      while (last && measure(`${last}…`) > maxWidth) last = last.slice(0, -1)
      kept[maxLines - 1] = `${last}…`
      return { size: current, lines: kept }
    }
  }
}

function roundedRect(context: CardContext, x: number, y: number, width: number, height: number, radius: number) {
  roundedRectPath(context, x, y, width, height, radius)
  context.fill()
}

function roundedRectPath(context: CardContext, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath()
  context.moveTo(x + radius, y)
  context.lineTo(x + width - radius, y)
  context.quadraticCurveTo(x + width, y, x + width, y + radius)
  context.lineTo(x + width, y + height - radius)
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  context.lineTo(x + radius, y + height)
  context.quadraticCurveTo(x, y + height, x, y + height - radius)
  context.lineTo(x, y + radius)
  context.quadraticCurveTo(x, y, x + radius, y)
  context.closePath()
}

/** 小图最多放大的倍数，避免截图被拉得太糊。 */
export const maxImageUpscale = 2

/**
 * 在给定区域内按比例完整绘制配图（不裁剪），水平居中、圆角。
 * @param context 画布上下文。
 * @param image 已解码的配图。
 * @param x 区域左边界。
 * @param y 区域上边界（图片顶部对齐这里）。
 * @param maxWidth 区域宽度。
 * @param maxHeight 区域高度。
 * @returns 实际绘制的高度；区域或图片尺寸无效时返回 0 且不绘制。
 */
export function drawContainedImage(context: CardContext, image: CardImage, x: number, y: number, maxWidth: number, maxHeight: number): number {
  if (!image.width || !image.height || maxWidth <= 0 || maxHeight <= 0) return 0
  const scale = Math.min(maxWidth / image.width, maxHeight / image.height, maxImageUpscale)
  const width = Math.round(image.width * scale)
  const height = Math.round(image.height * scale)
  const left = Math.round(x + (maxWidth - width) / 2)
  context.save()
  roundedRectPath(context, left, y, width, height, Math.min(24, width / 2, height / 2))
  context.clip()
  context.drawImage(image, left, y, width, height)
  context.restore()
  return height
}

function drawLines(context: CardContext, lines: string[], x: number, y: number, lineHeight: number) {
  lines.forEach((line, index) => context.fillText(line, x, y + index * lineHeight))
  return y + lines.length * lineHeight
}

/**
 * 在画布上绘制封面：强调色条、大标题、副标题和底部标注。没有配图时标题区垂直居中并带装饰圆环；
 * 有配图时标题在上、配图在下方剩余空间内完整显示。
 * @param context 1080×1440 画布的 2D 上下文。
 * @param cover 封面文字。
 * @param theme 模板配色。
 * @param label 可选的底部标注（如来源或账号名），为空时不绘制。
 * @param image 可选的已解码配图。
 */
export function drawCover(context: CardContext, cover: Pick<StudioCover, 'title' | 'subtitle'>, theme: CardThemeColors, label = '', image: CardImage | null = null) {
  context.textBaseline = 'top'
  context.fillStyle = theme.background
  context.fillRect(0, 0, cardWidth, cardHeight)
  if (image) {
    drawCoverWithImage(context, cover, theme, label, image)
    return
  }
  context.fillStyle = theme.accent
  context.beginPath(); context.arc(cardWidth - 120, 210, 260, 0, Math.PI * 2); context.fill()
  context.fillStyle = theme.background
  context.beginPath(); context.arc(cardWidth - 120, 210, 200, 0, Math.PI * 2); context.fill()

  const title = fitText(context, cover.title, { maxWidth: cardWidth - margin * 2, maxLines: 4, maxSize: 120, minSize: 72, weight: 800 })
  const titleLineHeight = Math.round(title.size * 1.25)
  const subtitle = cover.subtitle ? fitText(context, cover.subtitle, { maxWidth: cardWidth - margin * 2, maxLines: 2, maxSize: 48, minSize: 34, weight: 500 }) : null
  const subtitleLineHeight = subtitle ? Math.round(subtitle.size * 1.4) : 0
  // 强调条 + 标题 + 副标题整体在 360 到底部标注之间垂直居中
  const blockHeight = 16 + 64 + title.lines.length * titleLineHeight + (subtitle ? 56 + subtitle.lines.length * subtitleLineHeight : 0)
  const top = Math.max(360, Math.round((360 + cardHeight - 200 - blockHeight) / 2))
  context.fillStyle = theme.accent
  context.fillRect(margin, top, 120, 16)
  context.font = `800 ${title.size}px ${fontFamily}`
  context.fillStyle = theme.foreground
  const y = drawLines(context, title.lines, margin, top + 80, titleLineHeight)
  if (subtitle) {
    context.font = `500 ${subtitle.size}px ${fontFamily}`
    context.fillStyle = theme.muted
    drawLines(context, subtitle.lines, margin, y + 56, subtitleLineHeight)
  }
  drawCoverLabel(context, theme, label)
}

function drawCoverLabel(context: CardContext, theme: CardThemeColors, label: string) {
  if (!label) return
  const footer = fitText(context, label, { maxWidth: cardWidth - margin * 2, maxLines: 1, maxSize: 32, minSize: 26, weight: 500 })
  context.fillStyle = theme.muted
  context.fillText(footer.lines[0] ?? '', margin, cardHeight - margin - footer.size)
}

function drawCoverWithImage(context: CardContext, cover: Pick<StudioCover, 'title' | 'subtitle'>, theme: CardThemeColors, label: string, image: CardImage) {
  // 标题与副标题收紧行数，把下方尽量多的空间留给配图
  const title = fitText(context, cover.title, { maxWidth: cardWidth - margin * 2, maxLines: 2, maxSize: 104, minSize: 64, weight: 800 })
  const subtitle = cover.subtitle ? fitText(context, cover.subtitle, { maxWidth: cardWidth - margin * 2, maxLines: 1, maxSize: 44, minSize: 32, weight: 500 }) : null
  const top = 160
  context.fillStyle = theme.accent
  context.fillRect(margin, top, 120, 16)
  context.font = `800 ${title.size}px ${fontFamily}`
  context.fillStyle = theme.foreground
  let y = drawLines(context, title.lines, margin, top + 64, Math.round(title.size * 1.25))
  if (subtitle) {
    context.font = `500 ${subtitle.size}px ${fontFamily}`
    context.fillStyle = theme.muted
    y = drawLines(context, subtitle.lines, margin, y + 32, Math.round(subtitle.size * 1.4))
  }
  const imageTop = y + 64
  const imageBottom = cardHeight - margin - (label ? 72 : 0)
  drawContainedImage(context, image, margin, imageTop, cardWidth - margin * 2, imageBottom - imageTop)
  drawCoverLabel(context, theme, label)
}

/**
 * 在画布上绘制一张信息卡：序号、小标题、可选配图和要点面板（高度随内容），底部显示页码。
 * 有配图时配图放在小标题下方，并至少为要点留出 300 像素。
 * 要点统一缩小字号直到放进面板；最小字号仍放不下时，逐步把每条要点限制为 3、2、1 行并以省略号结尾。
 * @param context 1080×1440 画布的 2D 上下文。
 * @param card 卡片文字。
 * @param index 卡片序号（从 1 开始，不含封面）。
 * @param total 卡片总数（不含封面）。
 * @param theme 模板配色。
 * @param image 可选的已解码配图。
 */
export function drawCard(context: CardContext, card: Pick<StudioCard, 'heading' | 'points'>, index: number, total: number, theme: CardThemeColors, image: CardImage | null = null) {
  context.textBaseline = 'top'
  context.fillStyle = theme.background
  context.fillRect(0, 0, cardWidth, cardHeight)

  context.fillStyle = theme.accent
  context.font = `800 56px ${fontFamily}`
  context.fillText(String(index).padStart(2, '0'), margin, margin)
  const heading = fitText(context, card.heading, { maxWidth: cardWidth - margin * 2, maxLines: 2, maxSize: 72, minSize: 52, weight: 800 })
  context.fillStyle = theme.foreground
  const headingBottom = drawLines(context, heading.lines, margin, margin + 96, Math.round(heading.size * 1.3))

  const panelBottom = cardHeight - margin - 72
  let panelTop = headingBottom + 56
  if (image) {
    const imageTop = headingBottom + 40
    const drawn = drawContainedImage(context, image, margin, imageTop, cardWidth - margin * 2, Math.min(620, panelBottom - imageTop - 40 - 300))
    if (drawn) panelTop = imageTop + drawn + 40
  }
  const padding = 64
  const bulletIndent = 48
  const textWidth = cardWidth - margin * 2 - padding * 2 - bulletIndent

  const available = panelBottom - panelTop - padding * 2
  const measure = (value: string) => context.measureText(value).width
  let size = 52
  let blocks: string[][] = []
  for (; size >= 30; size -= 2) {
    context.font = `500 ${size}px ${fontFamily}`
    blocks = card.points.map((point) => wrapText(point, textWidth, measure))
    const height = blocks.reduce((sum, lines) => sum + lines.length * size * 1.5, 0) + (blocks.length - 1) * size * 1.1
    if (height <= available) break
  }
  size = Math.max(size, 30)
  context.font = `500 ${size}px ${fontFamily}`
  const blocksHeight = () => blocks.reduce((sum, lines) => sum + lines.length * size * 1.5, 0) + (blocks.length - 1) * size * 1.1
  // 最小字号仍放不下：逐步收紧每条要点的行数上限（3 → 2 → 1），超出部分以省略号结尾
  for (let maxLines = 3; maxLines >= 1 && blocksHeight() > available; maxLines -= 1) {
    blocks = card.points.map((point) => fitText(context, point, { maxWidth: textWidth, maxLines, maxSize: size, minSize: size, weight: 500 }).lines)
  }
  // 面板高度跟随内容，避免要点很少时下方大片留白
  context.fillStyle = theme.panel
  roundedRect(context, margin, panelTop, cardWidth - margin * 2, Math.min(panelBottom - panelTop, Math.ceil(blocksHeight()) + padding * 2), 36)
  context.font = `500 ${size}px ${fontFamily}`
  let y = panelTop + padding
  const lineHeight = Math.round(size * 1.5)
  for (const lines of blocks) {
    context.fillStyle = theme.accent
    context.beginPath(); context.arc(margin + padding + 10, y + size * 0.62, 9, 0, Math.PI * 2); context.fill()
    context.fillStyle = theme.foreground
    y = drawLines(context, lines, margin + padding + bulletIndent, y, lineHeight) + Math.round(size * 1.1)
  }

  context.fillStyle = theme.muted
  context.font = `500 30px ${fontFamily}`
  const page = `${index} / ${total}`
  context.fillText(page, cardWidth - margin - context.measureText(page).width, cardHeight - margin - 30)
}

async function canvasToPng(draw: (context: CardContext) => void): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = cardWidth
  canvas.height = cardHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器不支持生成卡片图片')
  draw(context)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('卡片 PNG 导出失败')), 'image/png'))
}

/**
 * 把封面与全部卡片渲染成 PNG（含配图）。
 * @param cards 封面与卡片文字及配图。
 * @param theme 模板名。
 * @param label 可选的封面底部标注。
 * @param loadImage 读取配图的函数，默认 loadCardImage（测试时可替换）。
 * @returns 依次为封面、卡片 1…N 的 PNG Blob。
 * @throws Error 浏览器不支持 canvas 2D、PNG 编码失败，或某张配图读取失败（错误信息指出是哪一张）时。
 * @remarks 使用浏览器字体与离屏 canvas，会先等待网页字体加载完成；不调用 AI。
 */
export async function renderStudioCards(cards: StudioCards, theme: StudioCardTheme, label = '', loadImage: (image: StudioCardImage) => Promise<CardImage> = loadCardImage): Promise<Blob[]> {
  if (typeof document !== 'undefined' && document.fonts) await document.fonts.ready
  const colors = cardThemes[theme]
  const load = async (image: StudioCardImage | null | undefined, name: string) => {
    if (!image) return null
    try { return await loadImage(image) } catch (cause) { throw new Error(`${name}的配图读取失败：${cause instanceof Error ? cause.message : '未知错误'}`) }
  }
  const release = (image: CardImage | null) => { if (image && 'close' in image && typeof image.close === 'function') image.close() }
  const coverImage = await load(cards.cover.image, '封面')
  const images = [await canvasToPng((context) => drawCover(context, cards.cover, colors, label, coverImage)).finally(() => release(coverImage))]
  for (const [index, card] of cards.cards.entries()) {
    const image = await load(card.image, `卡片 ${index + 1} `)
    images.push(await canvasToPng((context) => drawCard(context, card, index + 1, cards.cards.length, colors, image)).finally(() => release(image)))
  }
  return images
}

/**
 * 配图在浏览器中可读取的同源地址。
 * @param image 配图引用。
 * @returns 上传的截图为 /api/studio/assets/:id，远程图片为经过鉴权的图片代理地址。
 * @throws Error 远程图片地址不是允许的 X 或 GitHub 图片时。
 */
export function cardImageUrl(image: StudioCardImage): string {
  return image.kind === 'asset' ? `/api/studio/assets/${encodeURIComponent(image.id)}` : studioImageProxyUrl(image.url)
}

/**
 * 读取并解码配图。
 * @param image 配图引用。
 * @returns 解码后的 ImageBitmap，用完由调用方关闭。
 * @throws Error 请求失败（带服务端错误信息）、不是图片或无法解码时。
 */
export async function loadCardImage(image: StudioCardImage): Promise<CardImage> {
  const response = await fetch(cardImageUrl(image))
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(body?.error || `HTTP ${response.status}`)
  }
  const blob = await response.blob()
  if (!blob.type.startsWith('image/')) throw new Error('返回的不是图片')
  try { return await createImageBitmap(blob) } catch { throw new Error('图片无法解码') }
}

/**
 * 列出封面与卡片文字中不符合导出要求的地方（编辑过程中允许暂时不合规）。
 * @param cards 当前编辑中的封面与卡片。
 * @returns 具体问题描述，例如「卡片 2 / 要点 3 超过 60 字符（当前 72）」，以及未填写的【待补充】占位；全部合规时返回空数组。不修改内容。
 */
export function studioCardsProblems(cards: StudioCards): string[] {
  const texts = [cards.cover.title, cards.cover.subtitle, ...cards.cards.flatMap((card) => [card.heading, ...card.points])]
  const placeholderCount = texts.reduce((sum, text) => sum + (text.match(studioPlaceholderPattern)?.length ?? 0), 0)
  const placeholders = placeholderCount ? [`封面与卡片还有 ${placeholderCount} 处【待补充】需要填写真实信息`] : []
  const result = studioCardsSchema.safeParse(cards)
  if (result.success) return placeholders
  return result.error.issues.map((issue) => {
    const [section, index, field, pointIndex] = issue.path
    const label = section === 'cover'
      ? `封面${index === 'title' ? '标题' : index === 'subtitle' ? '副标题' : ''}`
      : section === 'cards' && typeof index === 'number'
        ? `卡片 ${index + 1}${field === 'heading' ? ' / 小标题' : field === 'points' ? ` / 要点${typeof pointIndex === 'number' ? ` ${pointIndex + 1}` : ''}` : ''}`
        : '卡片'
    const value = issue.path.reduce<unknown>((current, part) => current && typeof current === 'object' ? (current as Record<PropertyKey, unknown>)[part] : undefined, cards)
    if (issue.code === 'too_big') return `${label}超过 ${String(issue.maximum)} ${typeof value === 'string' ? `字符（当前 ${value.length}）` : '项'}`
    if (issue.code === 'too_small') return `${label}为空或数量不足`
    return `${label}格式不正确`
  }).concat(placeholders)
}
