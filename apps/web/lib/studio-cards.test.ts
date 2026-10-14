import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StudioCards } from '@redscope/contracts'
import { cardHeight, cardImageUrl, cardThemes, cardWidth, drawCard, drawContainedImage, drawCover, fitText, loadCardImage, maxImageUpscale, renderStudioCards, studioCardsProblems, wrapText, type CardContext, type CardImage } from './studio-cards.ts'

// 每个字符按「字号 × 系数」计宽：中文 1，其余 0.5，模拟真实字体的大致比例
const width = (text: string, size: number) => [...text].reduce((sum, char) => sum + (/[\u0000-ÿ]/.test(char) ? 0.5 : 1) * size, 0)
const measure = (text: string) => width(text, 10)

function fakeContext() {
  const texts: Array<{ text: string; x: number; y: number; font: string; fill: string }> = []
  const images: Array<{ x: number; y: number; w: number; h: number }> = []
  const context = {
    font: '10px sans-serif', fillStyle: '', textBaseline: '',
    measureText: (text: string) => ({ width: width(text, parseInt(context.font.split(' ')[1] ?? context.font)) }),
    fillText: (text: string, x: number, y: number) => { texts.push({ text, x, y, font: context.font, fill: String(context.fillStyle) }) },
    fillRect: () => {}, beginPath: () => {}, arc: () => {}, fill: () => {}, moveTo: () => {}, lineTo: () => {}, quadraticCurveTo: () => {}, closePath: () => {},
    save: () => {}, restore: () => {}, clip: () => {},
    drawImage: (_image: unknown, x: number, y: number, w: number, h: number) => { images.push({ x, y, w, h }) },
  }
  return { context: context as unknown as CardContext, texts, images }
}

const cards: StudioCards = {
  cover: { title: '菜单栏管 Mac 风扇', subtitle: '开源、免费、支持温控曲线', image: null },
  cards: [{ heading: '它能做什么', points: ['菜单栏显示风扇转速', '桌面小组件'], image: null }, { heading: '怎么安装', points: ['Homebrew 或 DMG'], image: null }],
}

test('wrapText keeps English words together, wraps CJK per character and keeps punctuation off line starts', () => {
  assert.deepEqual(wrapText('Hello world', 40, measure), ['Hello', 'world'])
  assert.deepEqual(wrapText('一二三四五六', 30, measure), ['一二三', '四五六'])
  assert.deepEqual(wrapText('一二三，四五', 30, measure), ['一二三，', '四五'])
  assert.deepEqual(wrapText('Supercalifragilistic', 40, measure), ['Supercal', 'ifragili', 'stic'])
  assert.deepEqual(wrapText('多行\n文本', 100, measure), ['多行 文本'])
  assert.deepEqual(wrapText('   ', 100, measure), [])
  // 最后一行只剩一个汉字时从上一行借一个字；上一行末尾是标点时不借
  assert.deepEqual(wrapText('一二三四五六七', 30, measure), ['一二三', '四五', '六七'])
  assert.deepEqual(wrapText('一二三四五，七', 60, measure), ['一二三四五，', '七'])
})

test('fitText shrinks to fit and truncates with an ellipsis at the minimum size', () => {
  const { context } = fakeContext()
  assert.deepEqual(fitText(context, '一二三四', { maxWidth: 200, maxLines: 1, maxSize: 60, minSize: 20 }), { size: 50, lines: ['一二三四'] })
  const truncated = fitText(context, '一'.repeat(40), { maxWidth: 100, maxLines: 2, maxSize: 30, minSize: 20 })
  assert.equal(truncated.size, 20)
  assert.equal(truncated.lines.length, 2)
  assert.ok(truncated.lines[1].endsWith('…'))
  assert.ok(width(truncated.lines[1], 20) <= 100)
})

test('drawCover renders title, subtitle and optional label inside the canvas', () => {
  const { context, texts } = fakeContext()
  drawCover(context, cards.cover, cardThemes.paper, 'helson-lin/FanBar')
  const all = texts.map((item) => item.text).join('')
  assert.match(all, /菜单栏管/); assert.match(all, /开源、免费/); assert.match(all, /helson-lin\/FanBar/)
  assert.ok(texts.every((item) => item.x >= 0 && item.x < cardWidth && item.y >= 0 && item.y < cardHeight))
  const plain = fakeContext()
  drawCover(plain.context, { title: '标题', subtitle: '' }, cardThemes.ink)
  assert.deepEqual(plain.texts.map((item) => item.text), ['标题'])
})

test('drawCard renders the index, heading, every point and the page number', () => {
  const { context, texts } = fakeContext()
  drawCard(context, cards.cards[0], 1, 2, cardThemes.mint)
  const values = texts.map((item) => item.text)
  assert.deepEqual([values[0], values.at(-1)], ['01', '1 / 2'])
  assert.ok(values.includes('它能做什么'))
  assert.ok(values.includes('菜单栏显示风扇转速') && values.includes('桌面小组件'))
  assert.ok(texts.every((item) => item.y < cardHeight))
})

test('drawCard truncates overlong points so the panel never overflows', () => {
  const { context, texts } = fakeContext()
  drawCard(context, { heading: '很多内容', points: Array(5).fill('很长的要点'.repeat(12)) }, 3, 5, cardThemes.paper)
  const pointTexts = texts.filter((item) => item.font.startsWith('500') && item.text !== '3 / 5')
  assert.ok(pointTexts.some((item) => item.text.endsWith('…')))
  assert.ok(pointTexts.every((item) => item.y < cardHeight - 96 - 72))
})

test('renderStudioCards renders a cover plus one PNG per card and reports canvas failures', async () => {
  const originalDocument = globalThis.document
  let failure: 'context' | 'blob' | null = null
  const sizes: Array<[number, number]> = []
  globalThis.document = {
    createElement: () => {
      const canvas = {
        width: 0, height: 0,
        getContext: () => failure === 'context' ? null : fakeContext().context,
        toBlob: (callback: (blob: Blob | null) => void) => { sizes.push([canvas.width, canvas.height]); callback(failure === 'blob' ? null : new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })) },
      }
      return canvas
    },
  } as unknown as Document
  try {
    const images = await renderStudioCards(cards, 'paper')
    assert.equal(images.length, 3)
    assert.deepEqual(sizes[0], [cardWidth, cardHeight])
    failure = 'context'; await assert.rejects(renderStudioCards(cards, 'ink'), /不支持生成卡片图片/)
    failure = 'blob'; await assert.rejects(renderStudioCards(cards, 'mint'), /PNG 导出失败/)
  } finally { globalThis.document = originalDocument }
})

test('studioCardsProblems names the exact card fields that block export', () => {
  assert.deepEqual(studioCardsProblems(cards), [])
  const problems = studioCardsProblems({
    cover: { title: '题'.repeat(25), subtitle: '', image: null },
    cards: [{ heading: '', points: ['点'.repeat(61)], image: null }, { heading: 'B', points: [], image: null }],
  })
  assert.deepEqual(problems, ['封面标题超过 24 字符（当前 25）', '卡片 1 / 小标题为空或数量不足', '卡片 1 / 要点 1超过 60 字符（当前 61）', '卡片 2 / 要点为空或数量不足'])
  assert.deepEqual(studioCardsProblems({ ...cards, cards: [cards.cards[0]] }), ['卡片为空或数量不足'])
})

test('studioCardsProblems counts unfilled placeholders across cover and cards', () => {
  const withPlaceholders: StudioCards = { cover: { title: '封面', subtitle: '【待补充：适用人群】', image: null }, cards: [{ heading: 'A', points: ['价格【待补充：价格】'], image: null }, { heading: 'B', points: ['ok'], image: null }] }
  assert.deepEqual(studioCardsProblems(withPlaceholders), ['封面与卡片还有 2 处【待补充】需要填写真实信息'])
})

const bitmap = (width: number, height: number, closed: { count: number } = { count: 0 }) => ({ width, height, close: () => { closed.count += 1 } }) as unknown as CardImage

test('drawContainedImage fits, centers and caps upscaling', () => {
  const { context, images } = fakeContext()
  assert.equal(drawContainedImage(context, bitmap(2000, 1000), 100, 50, 800, 600), 400)
  assert.deepEqual(images[0], { x: 100, y: 50, w: 800, h: 400 })
  assert.equal(drawContainedImage(context, bitmap(100, 100), 0, 0, 800, 600), 100 * maxImageUpscale)
  assert.deepEqual(images[1], { x: 300, y: 0, w: 200, h: 200 })
  assert.equal(drawContainedImage(context, bitmap(0, 100), 0, 0, 800, 600), 0)
  assert.equal(drawContainedImage(context, bitmap(100, 100), 0, 0, 800, 0), 0)
  assert.equal(images.length, 2)
})

test('cards with an image draw it under the heading and keep points below it', () => {
  const { context, texts, images } = fakeContext()
  drawCard(context, { heading: '界面', points: ['菜单栏显示转速', '六种图标'] }, 1, 2, cardThemes.paper, bitmap(1600, 1000))
  assert.equal(images.length, 1)
  const heading = texts.find((item) => item.text === '界面')!
  const point = texts.find((item) => item.text === '菜单栏显示转速')!
  assert.ok(images[0].y > heading.y && point.y > images[0].y + images[0].h)
  assert.ok(images[0].h <= 620 && point.y < cardHeight - 96 - 72)
})

test('covers with an image put the title on top and the image below without the decorative ring', () => {
  const { context, texts, images } = fakeContext()
  drawCover(context, { title: '菜单栏管 Mac 风扇', subtitle: '开源免费' }, cardThemes.ink, 'helson-lin/FanBar', bitmap(1200, 800))
  const title = texts.find((item) => item.text.includes('菜单栏'))!
  assert.equal(images.length, 1)
  assert.ok(title.y < images[0].y)
  assert.ok(images[0].y + images[0].h <= cardHeight - 96 - 72)
  assert.ok(texts.some((item) => item.text === 'helson-lin/FanBar'))
})

test('renderStudioCards loads, draws and releases images, and names the card whose image fails', async () => {
  const originalDocument = globalThis.document
  const drawn: string[] = []
  globalThis.document = { createElement: () => {
    const { context, images } = fakeContext()
    return { width: 0, height: 0, getContext: () => context, toBlob: (callback: (blob: Blob) => void) => { drawn.push(String(images.length)); callback(new Blob([new Uint8Array([1])], { type: 'image/png' })) } }
  } } as unknown as Document
  try {
    const closed = { count: 0 }
    const withImages: StudioCards = {
      cover: { ...cards.cover, image: { kind: 'asset', id: '00000000-0000-4000-8000-000000000001' } },
      cards: [{ ...cards.cards[0], image: { kind: 'remote', url: 'https://raw.githubusercontent.com/o/r/main/a.png' } }, cards.cards[1]],
    }
    const requested: unknown[] = []
    const result = await renderStudioCards(withImages, 'paper', '', async (image) => { requested.push(image); return bitmap(800, 600, closed) })
    assert.equal(result.length, 3)
    assert.deepEqual(drawn, ['1', '1', '0'])
    assert.equal(requested.length, 2)
    assert.equal(closed.count, 2)
    await assert.rejects(renderStudioCards(withImages, 'paper', '', async (image) => { if (image.kind === 'remote') throw new Error('HTTP 404'); return bitmap(10, 10) }), /卡片 1 的配图读取失败：HTTP 404/)
  } finally { globalThis.document = originalDocument }
})

test('cardImageUrl serves uploads and remote images through same-origin routes', () => {
  assert.equal(cardImageUrl({ kind: 'asset', id: '00000000-0000-4000-8000-000000000001' }), '/api/studio/assets/00000000-0000-4000-8000-000000000001')
  const url = 'https://raw.githubusercontent.com/o/r/main/a.png'
  assert.equal(cardImageUrl({ kind: 'remote', url }), `/api/studio/image?url=${encodeURIComponent(url)}`)
  assert.throws(() => cardImageUrl({ kind: 'remote', url: 'https://evil.example/a.png' }))
})

test('loadCardImage decodes images and reports HTTP and type errors', async () => {
  const originalFetch = globalThis.fetch
  const originalBitmap = globalThis.createImageBitmap
  globalThis.createImageBitmap = (async () => bitmap(5, 5)) as typeof createImageBitmap
  try {
    globalThis.fetch = async () => new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'image/png' } })
    assert.equal((await loadCardImage({ kind: 'asset', id: '00000000-0000-4000-8000-000000000001' })).width, 5)
    globalThis.fetch = async () => Response.json({ error: '截图不存在' }, { status: 404 })
    await assert.rejects(loadCardImage({ kind: 'asset', id: '00000000-0000-4000-8000-000000000001' }), /截图不存在/)
    globalThis.fetch = async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })
    await assert.rejects(loadCardImage({ kind: 'asset', id: '00000000-0000-4000-8000-000000000001' }), /不是图片/)
    globalThis.fetch = async () => new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'image/png' } })
    globalThis.createImageBitmap = (async () => { throw new Error('decode') }) as typeof createImageBitmap
    await assert.rejects(loadCardImage({ kind: 'asset', id: '00000000-0000-4000-8000-000000000001' }), /无法解码/)
  } finally { globalThis.fetch = originalFetch; globalThis.createImageBitmap = originalBitmap }
})
