import assert from 'node:assert/strict'
import { test } from 'node:test'
import { studioRequestSchema, tweetSourceSchema } from '@redscope/contracts'
import { readTopicSource as readTopicSourceFor } from './studio-sources.ts'
import { createStudioRoutes, withResearch, detectImageType, generateStudioDraft, maxGenerationAttempts, maxStudioAssetBytes, parseTweetUrl, readStudioSource, readTweetSource, studioRoutes, validateStudioRequestUrl } from './content-studio.ts'

const url = 'https://x.com/example/status/1234567890123456789'
const photo = 'https://pbs.twimg.com/media/example.jpg'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64')
const inlinePhoto = `data:image/png;base64,${png.toString('base64')}`
const input = studioRequestSchema.parse({ url })
const copy = { summary: '作者分享开发经验', title: '开发者的三个小习惯', body: '先验证想法，再投入开发。', tags: ['独立开发'], imageAnalysis: [], cards: [{ heading: '先验证想法', body: '从真实需求开始' }, { heading: '做一个小版本', body: '尽早收集反馈' }, { heading: '持续迭代', body: '根据反馈改善' }] }

async function mockProvider(run: () => Promise<void>, responder: typeof fetch, config: Record<string, string> = {}, imageResponder: typeof fetch = async () => new Response(png)) {
  const originalFetch = globalThis.fetch
  const names = ['DEEPSEEK_API_KEY', 'DEEPSEEK_VISION_MODEL', 'CONTENT_AI_API_KEY', 'CONTENT_AI_MODEL', 'CONTENT_VISION_MODEL', 'CONTENT_AI_BASE_URL', 'X_BEARER_TOKEN']
  const previous = names.map((name) => process.env[name])
  names.forEach((name) => delete process.env[name])
  Object.assign(process.env, config)
  globalThis.fetch = (url, init) => /^https:\/\/(pbs\.twimg\.com\/media|raw\.githubusercontent\.com)\//.test(String(url)) ? imageResponder(url, init) : responder(url, init)
  try { await run() } finally {
    globalThis.fetch = originalFetch
    names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index] })
  }
}

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const completion = (value: unknown = { ...copy, imageStatus: 'analyzed' }) => json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }] })

test('canonicalizes accepted post links and photo suffixes', () => {
  assert.deepEqual(parseTweetUrl(`${url}/photo/1?s=20`), { url, id: '1234567890123456789' })
  assert.equal(parseTweetUrl(url.replace('x.com', 'mobile.twitter.com')).url, url)
  assert.equal(parseTweetUrl('https://x.com/i/web/status/123').id, '123')
})

test('rejects user-controlled hosts, ports, credentials and non-post paths', () => {
  for (const value of ['bad', 'http://x.com/a/status/1', 'https://x.com.attacker.com/a/status/1', 'https://user@x.com/a/status/1', 'https://x.com:444/a/status/1', 'https://127.0.0.1/a/status/1', 'https://x.com/a', 'https://x.com/a/status/abc', 'https://x.com/a/status/1/anything']) assert.throws(() => parseTweetUrl(value))
})

test('validates manual image domains and request length', () => {
  assert.equal(studioRequestSchema.safeParse({ url, text: '原文', images: [photo] }).success, true)
  for (const image of ['http://pbs.twimg.com/media/a', 'https://evil.example/media/a', 'https://pbs.twimg.com:8443/media/a', 'https://user@pbs.twimg.com/media/a', 'https://pbs.twimg.com/profile_images/a']) assert.equal(studioRequestSchema.safeParse({ url, text: '原文', images: [image] }).success, false)
  assert.equal(studioRequestSchema.safeParse({ url, text: 'a'.repeat(12001) }).success, false)
  assert.equal(studioRequestSchema.safeParse({ url, images: [photo] }).success, true)
})

test('manual source bypasses network and preserves attribution caveat', async () => {
  await mockProvider(async () => {
    const source = await readTweetSource(studioRequestSchema.parse({ url, text: '原文', images: [photo] }))
    assert.equal(source.mode, 'manual'); assert.equal(source.text, '原文'); assert.deepEqual(source.images, [photo]); assert.match(source.warnings[0], /未验证/)
  }, async () => { throw new Error('must not fetch') })
})

test('public source collects only valid photos and warns about videos and quotes', async () => {
  await mockProvider(async () => {
    const source = await readTweetSource(input)
    assert.equal(source.mode, 'public'); assert.deepEqual(source.images, [photo]); assert.equal(source.author, 'example')
    assert.match(source.warnings.join(' '), /视频/); assert.match(source.warnings.join(' '), /引用/)
  }, async (request, init) => {
    assert.match(String(request), /^https:\/\/cdn\.syndication\.twimg\.com\/tweet-result/)
    assert.equal(init?.redirect, 'error')
    return json({ text: '原文', user: { screen_name: 'example' }, photos: [{ url: photo }, { url: 'https://evil.example/image' }], video: {}, quoted_tweet: {} })
  })
})

test('falls back to authenticated X API and uses long-form note text', async () => {
  await mockProvider(async () => {
    const source = await readTweetSource(input)
    assert.equal(source.mode, 'api'); assert.equal(source.text, '完整长文'); assert.deepEqual(source.images, [photo])
  }, async (request, init) => {
    if (String(request).includes('syndication')) return json({}, 404)
    assert.match(String(request), /^https:\/\/api\.x\.com\/2\/tweets\//)
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer test-token')
    return json({ data: { text: '摘要', note_tweet: { text: '完整长文' } }, includes: { users: [{ username: 'author' }], media: [{ type: 'photo', url: photo }, { type: 'video', url: photo }] } })
  }, { X_BEARER_TOKEN: 'test-token' })
})

test('unavailable public and API sources produce actionable errors', async () => {
  await mockProvider(async () => { await assert.rejects(readTweetSource(input), /补充正文/) }, async () => json({}))
  await mockProvider(async () => { await assert.rejects(readTweetSource(input), /Token、额度/) }, async () => json({}, 403), { X_BEARER_TOKEN: 'bad' })
})

test('text-only generation makes one AI call and removes hallucinated image analysis', async () => {
  let calls = 0
  await mockProvider(async () => {
    const result = await generateStudioDraft(studioRequestSchema.parse({ url, text: '原文' }))
    assert.equal(result.imageMode, 'text-only'); assert.deepEqual(result.copy.imageAnalysis, []); assert.equal(result.copy.title, copy.title); assert.equal(calls, 1)
  }, async (request, init) => {
    calls++; assert.equal(String(request), 'https://api.deepseek.com/chat/completions')
    const body = JSON.parse(String(init?.body)); assert.equal(body.model, 'deepseek-chat'); assert.equal(typeof body.messages[1].content, 'string')
    return completion({ ...copy, imageAnalysis: ['不应保留的推测'] })
  }, { DEEPSEEK_API_KEY: 'test', CONTENT_AI_BASE_URL: 'https://api.openai.com/v1', CONTENT_AI_MODEL: 'gpt-4.1-mini' })
})

test('vision generation sends original photos to configured model', async () => {
  await mockProvider(async () => {
    const result = await generateStudioDraft(studioRequestSchema.parse({ url, text: '原文', images: [photo] }))
    assert.equal(result.imageMode, 'vision'); assert.deepEqual(result.copy.imageAnalysis, ['可见图表'])
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body)); assert.equal(body.model, 'vision-test'); assert.equal(body.messages[1].content[1].image_url.url, inlinePhoto)
    assert.equal(body.messages[1].content[1].image_url.detail, 'high')
    return completion({ ...copy, imageStatus: 'analyzed', imageAnalysis: ['可见图表'] })
  }, { CONTENT_AI_API_KEY: 'test', CONTENT_VISION_MODEL: 'vision-test' })
})

test('generation rejects missing keys, invalid JSON, malformed copy, truncation and provider errors', async () => {
  const manual = studioRequestSchema.parse({ url, text: '原文' })
  await mockProvider(async () => { await assert.rejects(generateStudioDraft(manual), /配置/) }, async () => completion())
  for (const [response, pattern] of [
    [() => json({ choices: [{ message: { content: 'not JSON' } }] }), /有效的 JSON/],
    [() => completion({ ...copy, title: null }), /标题.*类型/],
    [() => json({ choices: [{ finish_reason: 'length' }] }), /截断/],
    [() => json({ error: 'secret provider details' }, 500), /服务请求失败/],
  ] as const) await mockProvider(async () => { await assert.rejects(generateStudioDraft(manual), pattern) }, async () => response(), { DEEPSEEK_API_KEY: 'test' })
})

test('vision rejects partial photo analysis', async () => {
  await mockProvider(async () => { await assert.rejects(generateStudioDraft(studioRequestSchema.parse({ url, text: '原文', images: [photo] })), /全部原图/) }, async () => completion(), { CONTENT_AI_API_KEY: 'test', CONTENT_VISION_MODEL: 'vision' })
})

test('HTTP route rejects malformed requests and returns validated drafts or useful errors', async () => {
  assert.equal((await studioRoutes.request('/generate', { method: 'POST', body: 'bad' })).status, 400)
  assert.equal((await studioRoutes.request('/generate', { method: 'POST', body: 'a'.repeat(65537) })).status, 413)
  assert.equal((await studioRoutes.request('/generate', { method: 'POST', body: JSON.stringify({ url: 'https://evil.example' }) })).status, 400)
  await mockProvider(async () => {
    const response = await studioRoutes.request('/generate', { method: 'POST', body: JSON.stringify({ url, text: '原文' }) })
    assert.equal(response.status, 200); assert.equal((await response.json()).data.copy.title, copy.title)
  }, async () => completion(), { DEEPSEEK_API_KEY: 'test' })
  await mockProvider(async () => { assert.equal((await studioRoutes.request('/generate', { method: 'POST', body: JSON.stringify({ url }) })).status, 502) }, async () => completion())
})

test('source contract accepts photo-only data but rejects an entirely empty source', () => {
  const source = { ...parseTweetUrl(url), author: 'example', text: '', images: [photo], mode: 'public', warnings: [] }
  assert.equal(tweetSourceSchema.safeParse(source).success, true)
  assert.equal(tweetSourceSchema.safeParse({ ...source, text: '  ', images: [] }).success, false)
})

test('manual photo-only input bypasses fetching without requiring a fabricated caption', async () => {
  await mockProvider(async () => {
    const source = await readTweetSource(studioRequestSchema.parse({ url, images: [photo] }))
    assert.equal(source.text, ''); assert.equal(source.mode, 'manual'); assert.deepEqual(source.images, [photo])
  }, async () => { throw new Error('must not fetch') })
})

test('public source accepts empty and missing captions and collects mediaDetails photos', async () => {
  for (const text of ['', undefined, 'https://t.co/photo']) {
    await mockProvider(async () => {
      const source = await readTweetSource(input)
      assert.equal(source.text, text ?? ''); assert.deepEqual(source.images, [photo]); assert.equal(source.mode, 'public')
    }, async () => json({ text, user: { screen_name: 'designer' }, photos: [{ url: photo }], mediaDetails: [{ type: 'photo', media_url_https: photo }, { type: 'video', media_url_https: 'https://pbs.twimg.com/media/video.jpg' }] }))
  }
  await mockProvider(async () => {
    assert.deepEqual((await readTweetSource(input)).images, [photo])
  }, async () => json({ mediaDetails: [{ type: 'photo', media_url_https: photo }] }))
})

test('API fallback accepts a photo-only post without caption', async () => {
  await mockProvider(async () => {
    const source = await readTweetSource(input)
    assert.equal(source.text, ''); assert.equal(source.mode, 'api'); assert.deepEqual(source.images, [photo])
  }, async (request) => String(request).includes('syndication') ? json({}) : json({ data: { id: input.url.split('/').pop(), text: '' }, includes: { media: [{ type: 'photo', url: photo }] } }), { X_BEARER_TOKEN: 'test-token' })
})

test('DeepSeek key automatically selects vision for design-only posts and ignores attachment links as a topic', async () => {
  for (const text of ['', 'https://t.co/photo', '✨ https://t.co/photo https://t.co/other']) {
    let modelCalls = 0
    await mockProvider(async () => {
      const result = await generateStudioDraft(input)
      assert.equal(result.imageMode, 'vision'); assert.equal(result.copy.title, '设计留白的视觉层级'); assert.equal(modelCalls, 1)
      assert.deepEqual(result.copy.imageAnalysis, ['可见界面中的留白与标题层级'])
    }, async (request, init) => {
      if (String(request).includes('syndication')) return json({ text, mediaDetails: [{ type: 'photo', media_url_https: photo }] })
      modelCalls++
      assert.equal(String(request), 'https://api.deepseek.com/chat/completions')
      const body = JSON.parse(String(init?.body))
      assert.equal(body.model, 'deepseek-flash'); assert.equal(body.thinking.type, 'disabled')
      assert.match(body.messages[0].content, /图片是唯一内容依据/); assert.match(body.messages[0].content, /布局、配色、字体、视觉层级/)
      assert.match(body.messages[1].content[0].text, /纯图片，以原图为准/); assert.doesNotMatch(body.messages[1].content[0].text, /t\.co/)
      assert.deepEqual(body.messages[1].content[1], { type: 'image_url', image_url: { url: inlinePhoto, detail: 'high' } })
      return completion({ ...copy, imageStatus: 'analyzed', title: '设计留白的视觉层级', imageAnalysis: ['可见界面中的留白与标题层级'] })
    }, { DEEPSEEK_API_KEY: 'test', CONTENT_AI_BASE_URL: 'https://api.openai.com/v1', CONTENT_AI_MODEL: 'gpt-4.1-mini' })
  }
})

test('mixed photo/text posts send both actual caption and images to DeepSeek with model override', async () => {
  await mockProvider(async () => {
    assert.equal((await generateStudioDraft(studioRequestSchema.parse({ url, text: '这张图展示界面设计', images: [photo] }))).imageMode, 'vision')
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body)); assert.equal(body.model, 'custom-vision')
    assert.match(body.messages[1].content[0].text, /这张图展示界面设计/)
    return completion({ ...copy, imageStatus: 'analyzed', imageAnalysis: ['可见界面'] })
  }, { DEEPSEEK_API_KEY: 'test', DEEPSEEK_VISION_MODEL: 'custom-vision' })
})

test('photo-only requests without compatible vision configuration stop before asking a text model', async () => {
  await mockProvider(async () => {
    await assert.rejects(generateStudioDraft(studioRequestSchema.parse({ url, images: [photo] })), /只有图片，需要视觉模型/)
  }, async () => { throw new Error('must not ask text model') }, { CONTENT_AI_API_KEY: 'test', CONTENT_AI_MODEL: 'text-model' })
})

test('link-only sources without extracted photos stop before calling a model', async () => {
  let calls = 0
  await mockProvider(async () => {
    await assert.rejects(generateStudioDraft(input), /未提取到图片或可分析正文/)
    assert.equal(calls, 1)
  }, async () => { calls++; return json({ text: 'https://t.co/photo' }) }, { DEEPSEEK_API_KEY: 'test' })
})

test('unreadable images and unconfirmed image access never yield a replacement text draft', async () => {
  for (const [value, pattern] of [[{ imageStatus: 'unreadable' }, /无法读取或辨认/], [copy, /未确认读取原图/]] as const) {
    await mockProvider(async () => {
      await assert.rejects(generateStudioDraft(studioRequestSchema.parse({ url, images: [photo] })), pattern)
    }, async () => completion(value), { DEEPSEEK_API_KEY: 'test' })
  }
  let calls = 0
  await mockProvider(async () => {
    await assert.rejects(generateStudioDraft(studioRequestSchema.parse({ url, images: [photo] })), /图片分析请求失败/)
    assert.equal(calls, 1)
  }, async () => { calls++; return json({}, 403) }, { DEEPSEEK_API_KEY: 'test' })
})

test('HTTP photo-only generation accepts images without text and returns actual vision mode', async () => {
  await mockProvider(async () => {
    const response = await studioRoutes.request('/generate', { method: 'POST', body: JSON.stringify({ url, images: [photo] }) })
    assert.equal(response.status, 200); assert.equal((await response.json()).data.imageMode, 'vision')
  }, async () => completion({ ...copy, imageStatus: 'analyzed', imageAnalysis: ['图片里的界面设计'] }), { DEEPSEEK_API_KEY: 'test' })
})

test('multiple observations of one photo are grouped without inventing photo attribution', async () => {
  await mockProvider(async () => {
    const result = await generateStudioDraft(studioRequestSchema.parse({ url, images: [photo] }))
    assert.deepEqual(result.copy.imageAnalysis, ['深绿色标题\n米黄色背景\n三个纵向卡片'])
  }, async () => completion({ ...copy, imageStatus: 'analyzed', imageAnalysis: ['深绿色标题', '米黄色背景', '三个纵向卡片'] }), { DEEPSEEK_API_KEY: 'test' })
})

test('multiple photo requests require one observation group per actual photo', async () => {
  const secondPhoto = 'https://pbs.twimg.com/media/second.jpg'
  await mockProvider(async () => {
    const result = await generateStudioDraft(studioRequestSchema.parse({ url, images: [photo, secondPhoto] }))
    assert.deepEqual(result.copy.imageAnalysis, ['第一张界面布局', '第二张字体层级'])
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body)); assert.equal(body.messages[1].content.length, 3)
    return completion({ ...copy, imageStatus: 'analyzed', imageAnalysis: ['第一张界面布局', '第二张字体层级'] })
  }, { DEEPSEEK_API_KEY: 'test' })
  await mockProvider(async () => {
    await assert.rejects(generateStudioDraft(studioRequestSchema.parse({ url, images: [photo, secondPhoto] })), /全部原图/)
  }, async () => completion({ ...copy, imageStatus: 'analyzed', imageAnalysis: ['无法归属的单条观察'] }), { DEEPSEEK_API_KEY: 'test' })
})

test('vision downloads X images without credentials or redirects and sends binary data, not CDN URLs', async () => {
  let downloads = 0
  await mockProvider(async () => {
    const draft = await generateStudioDraft(studioRequestSchema.parse({ url, images: [photo] }))
    assert.equal(draft.source.images[0], photo); assert.equal(downloads, 1)
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body))
    assert.equal(body.messages[1].content[1].image_url.url, inlinePhoto)
    assert.doesNotMatch(body.messages[1].content[1].image_url.url, /pbs\.twimg/)
    return completion({ ...copy, imageStatus: 'analyzed', imageAnalysis: ['可见设计'] })
  }, { DEEPSEEK_API_KEY: 'test' }, async (request, init) => {
    downloads++; assert.equal(String(request), photo); assert.equal(init?.redirect, 'error'); assert.equal(init?.headers, undefined)
    assert.ok(init?.signal)
    return new Response(png, { headers: { 'Content-Type': 'image/jpeg' } })
  })
})

test('vision detects supported formats from bytes and preserves image order', async () => {
  const fixtures = [
    { bytes: png, mime: 'image/png' },
    { bytes: Buffer.from('ffd8ffe000104a464946', 'hex'), mime: 'image/jpeg' },
    { bytes: Buffer.from('GIF89a000000', 'ascii'), mime: 'image/gif' },
    { bytes: Buffer.from('RIFF0000WEBP0000', 'ascii'), mime: 'image/webp' },
  ]
  const images = fixtures.map((_, index) => `https://pbs.twimg.com/media/format${index}.jpg`)
  await mockProvider(async () => {
    const draft = await generateStudioDraft(studioRequestSchema.parse({ url, images }))
    assert.equal(draft.copy.imageAnalysis.length, 4)
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body))
    fixtures.forEach((fixture, index) => assert.equal(body.messages[1].content[index + 1].image_url.url, `data:${fixture.mime};base64,${fixture.bytes.toString('base64')}`))
    return completion({ ...copy, imageStatus: 'analyzed', imageAnalysis: ['图一', '图二', '图三', '图四'] })
  }, { DEEPSEEK_API_KEY: 'test' }, async (request) => new Response(fixtures[images.indexOf(String(request))].bytes))
})

test('image download HTTP errors, timeouts and HTML responses stop before model invocation', async () => {
  const cases: Array<{ responder: typeof fetch; pattern: RegExp }> = [
    { responder: async () => new Response('denied', { status: 403 }), pattern: /第 1 张原图下载失败（HTTP 403）/ },
    { responder: async () => { throw new DOMException('timeout', 'TimeoutError') }, pattern: /第 1 张原图下载超时/ },
    { responder: async () => { throw new Error('network error') }, pattern: /第 1 张原图无法下载/ },
    { responder: async () => new Response('<html>error</html>', { headers: { 'Content-Type': 'image/png' } }), pattern: /不是支持的/ },
    { responder: async () => new Response(null), pattern: /内容为空/ },
    { responder: async () => new Response(png, { headers: { 'Content-Length': String(8 * 1024 * 1024 + 1) } }), pattern: /超过 8 MB/ },
    { responder: async () => new Response(new Uint8Array(8 * 1024 * 1024 + 1)), pattern: /超过 8 MB/ },
    { responder: async () => new Response(new ReadableStream({ start(controller) { controller.error(new Error('interrupted')) } })), pattern: /下载中断或超时/ },
  ]
  for (const { responder, pattern } of cases) {
    let modelCalls = 0
    await mockProvider(async () => {
      await assert.rejects(generateStudioDraft(studioRequestSchema.parse({ url, images: [photo] })), pattern)
      assert.equal(modelCalls, 0)
    }, async () => { modelCalls++; throw new Error('must not invoke model') }, { DEEPSEEK_API_KEY: 'test' }, responder)
  }
})

test('model failures preserve HTTP status and actionable diagnostics without leaking upstream bodies', async () => {
  const cases: Array<[number, RegExp]> = [[400, /模型拒绝/], [401, /认证失败/], [402, /余额不足/], [403, /访问被拒绝/], [404, /不存在/], [429, /限流/], [503, /暂时不可用/]]
  for (const [status, pattern] of cases) await mockProvider(async () => {
    await assert.rejects(generateStudioDraft(studioRequestSchema.parse({ url, images: [photo] })), (error: Error) => {
      assert.match(error.message, new RegExp(`HTTP ${status}`)); assert.match(error.message, pattern); assert.doesNotMatch(error.message, /private-upstream-body/)
      return true
    })
  }, async () => json({ error: 'private-upstream-body' }, status), { DEEPSEEK_API_KEY: 'test' })
  await mockProvider(async () => {
    await assert.rejects(generateStudioDraft(studioRequestSchema.parse({ url, images: [photo] })), /图片分析请求超时/)
  }, async () => { throw new DOMException('expired', 'TimeoutError') }, { DEEPSEEK_API_KEY: 'test' })
  await mockProvider(async () => {
    await assert.rejects(generateStudioDraft(studioRequestSchema.parse({ url, images: [photo] })), /无法解析模型服务地址/)
  }, async () => { throw new Error('fetch failed', { cause: { code: 'ENOTFOUND' } }) }, { DEEPSEEK_API_KEY: 'test' })
})

test('copy-only generation does not ask for or return generated information cards', async () => {
  await mockProvider(async () => {
    const draft = await generateStudioDraft(studioRequestSchema.parse({ url, text: '这是一段原文' }))
    assert.equal('cards' in draft.copy, false)
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body)); assert.match(body.messages[0].content, /只生成文案，不生成图文卡片/)
    const { cards: _legacyCards, ...copyOnly } = copy
    return completion(copyOnly)
  }, { DEEPSEEK_API_KEY: 'test' })
})

test('image proxy accepts only fixed X media and returns verified image bytes with private caching', async () => {
  for (const url of ['https://evil.example/image.jpg', 'http://pbs.twimg.com/media/a.jpg', 'https://pbs.twimg.com:444/media/a.jpg']) assert.equal((await studioRoutes.request(`/image?url=${encodeURIComponent(url)}`)).status, 400)
  await mockProvider(async () => {
    const response = await studioRoutes.request(`/image?url=${encodeURIComponent(photo)}`)
    assert.equal(response.status, 200); assert.equal(response.headers.get('Content-Type'), 'image/png'); assert.match(response.headers.get('Cache-Control') ?? '', /private/)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png)
  }, async () => { throw new Error('must not call model') })
  await mockProvider(async () => {
    const response = await studioRoutes.request(`/image?url=${encodeURIComponent(photo)}`)
    assert.equal(response.status, 502); assert.match((await response.json()).error, /HTTP 403/)
  }, async () => { throw new Error('must not call model') }, {}, async () => new Response('forbidden', { status: 403 }))
})

test('account context steers generation as writing guidance, not as a fact source', async () => {
  await mockProvider(async () => {
    await generateStudioDraft(studioRequestSchema.parse({ url, text: '原文' }), { accountContext: '账号画像：\n- 定位/赛道：AI 内容生产工具' })
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body))
    assert.match(body.messages[0].content, /tags 优先使用内容支柱/)
    assert.match(body.messages[1].content, /账号上下文（仅决定写法，不是事实来源）：\n账号画像：\n- 定位\/赛道：AI 内容生产工具/)
    return completion(copy)
  }, { DEEPSEEK_API_KEY: 'test' })
  await mockProvider(async () => {
    await generateStudioDraft(studioRequestSchema.parse({ url, text: '原文' }), { accountContext: '  ' })
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body))
    assert.doesNotMatch(body.messages[0].content, /账号上下文/)
    assert.doesNotMatch(body.messages[1].content, /账号上下文/)
    return completion(copy)
  }, { DEEPSEEK_API_KEY: 'test' })
})

test('studio routes load account context and fall back to none when loading fails', async () => {
  for (const [loader, expected] of [
    [async () => '账号画像：测试画像', /测试画像/],
    [async () => { throw new Error('db down') }, null],
  ] as const) {
    const routes = createStudioRoutes({ loadAccountContext: loader })
    const originalError = console.error
    console.error = () => {}
    try {
      await mockProvider(async () => {
        assert.equal((await routes.request('/generate', { method: 'POST', body: JSON.stringify({ url, text: '原文' }) })).status, 200)
      }, async (_request, init) => {
        const user = JSON.parse(String(init?.body)).messages[1].content
        if (expected) assert.match(user, expected)
        else assert.doesNotMatch(user, /账号上下文/)
        return completion(copy)
      }, { DEEPSEEK_API_KEY: 'test' })
    } finally { console.error = originalError }
  }
})

test('validateStudioRequestUrl checks links per source kind without network access', () => {
  assert.doesNotThrow(() => validateStudioRequestUrl(studioRequestSchema.parse({ url })))
  assert.doesNotThrow(() => validateStudioRequestUrl(studioRequestSchema.parse({ kind: 'github', url: 'https://github.com/a/b' })))
  assert.doesNotThrow(() => validateStudioRequestUrl(studioRequestSchema.parse({ kind: 'web', url: 'https://a.example/post' })))
  assert.doesNotThrow(() => validateStudioRequestUrl(studioRequestSchema.parse({ kind: 'text', text: '内容' })))
  assert.throws(() => validateStudioRequestUrl(studioRequestSchema.parse({ kind: 'github', url: 'https://gitlab.com/a/b' })), /GitHub|github/)
  assert.throws(() => validateStudioRequestUrl(studioRequestSchema.parse({ kind: 'web', url: 'ftp://a.example' })), /http/)
  assert.throws(() => validateStudioRequestUrl(studioRequestSchema.parse({ kind: 'text', text: '内容', url: 'nope' })), /来源链接/)
  assert.throws(() => validateStudioRequestUrl(studioRequestSchema.parse({ kind: 'x', url: 'https://github.com/a/b' })))
})

test('readStudioSource dispatches pasted text without network access', async () => {
  await mockProvider(async () => {
    const source = await readStudioSource(studioRequestSchema.parse({ kind: 'text', text: '我整理的 AI 写作流程' }))
    assert.equal(source.kind, 'text')
  }, async () => { throw new Error('should not fetch') })
})

test('GitHub sources generate with project guidance and no photos', async () => {
  await mockProvider(async () => {
    const result = await generateStudioDraft(studioRequestSchema.parse({ kind: 'github', url: 'https://github.com/a/b' }))
    assert.deepEqual([result.source.kind, result.imageMode, result.source.images], ['github', 'text-only', []])
  }, async (request, init) => {
    const target = String(request)
    if (target.endsWith('/readme')) return new Response('# B\n一个开源工具')
    if (target.startsWith('https://api.github.com/')) return json({ full_name: 'a/b', description: '开源工具' })
    const body = JSON.parse(String(init?.body))
    assert.match(body.messages[0].content, /把提供的GitHub素材转成小红书图文草稿/)
    assert.match(body.messages[0].content, /素材是一个开源项目/)
    assert.match(body.messages[0].content, /本次素材没有可用的配图/)
    assert.match(body.messages[1].content, /素材来源：GitHub\n来源作者（仅标注归属）：a\n来源标题：a\/b/)
    return completion(copy)
  }, { DEEPSEEK_API_KEY: 'test' })
})

test('studio route reports per-kind validation errors before generating', async () => {
  const send = (body: unknown) => studioRoutes.request('/generate', { method: 'POST', body: JSON.stringify(body) })
  const missing = await send({ kind: 'text' })
  assert.equal(missing.status, 400)
  assert.match(((await missing.json()) as { error: string }).error, /粘贴素材正文/)
  assert.equal((await send({ kind: 'github', url: 'https://gitlab.com/a/b' })).status, 400)
})

test('malformed model output is retried once, then reported', async () => {
  const manual = studioRequestSchema.parse({ url, text: '原文' })
  let calls = 0
  await mockProvider(async () => {
    assert.equal((await generateStudioDraft(manual)).copy.title, copy.title)
  }, async () => (calls += 1) === 1 ? json({ choices: [{ message: { content: '{"summary": "截' } }] }) : completion(copy), { DEEPSEEK_API_KEY: 'test' })
  assert.equal(calls, 2)

  for (const bad of [() => json({ choices: [{ message: { content: 'not JSON' } }] }), () => completion({ ...copy, title: null })]) {
    calls = 0
    await mockProvider(async () => { await assert.rejects(generateStudioDraft(manual), /有效的 JSON|格式错误/) }, async () => { calls += 1; return bad() }, { DEEPSEEK_API_KEY: 'test' })
    assert.equal(calls, maxGenerationAttempts)
  }
})

test('unreadable images, truncation and provider failures are not retried', async () => {
  for (const [request, response, config] of [
    [studioRequestSchema.parse({ url, text: '原文', images: [photo] }), () => completion({ imageStatus: 'unreadable' }), { CONTENT_AI_API_KEY: 'test', CONTENT_VISION_MODEL: 'vision' }],
    [studioRequestSchema.parse({ url, text: '原文' }), () => json({ choices: [{ finish_reason: 'length' }] }), { DEEPSEEK_API_KEY: 'test' }],
    [studioRequestSchema.parse({ url, text: '原文' }), () => json({}, 500), { DEEPSEEK_API_KEY: 'test' }],
  ] as const) {
    let calls = 0
    await mockProvider(async () => { await assert.rejects(generateStudioDraft(request)) }, async () => { calls += 1; return response() }, config)
    assert.equal(calls, 1)
  }
})

test('own-work sources switch to first person and keep the flag on the draft', async () => {
  await mockProvider(async () => {
    const result = await generateStudioDraft(studioRequestSchema.parse({ kind: 'text', text: '我做的开源工具 FanBar', ownWork: true }))
    assert.equal(result.source.ownWork, true)
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body))
    assert.match(body.messages[0].content, /账号主人自己的作品：用第一人称讲述/)
    assert.match(body.messages[0].content, /不得编造/)
    return completion(copy)
  }, { DEEPSEEK_API_KEY: 'test' })
  await mockProvider(async () => {
    assert.equal((await generateStudioDraft(studioRequestSchema.parse({ kind: 'text', text: '别人的文章' }))).source.ownWork, false)
  }, async (_request, init) => {
    assert.doesNotMatch(JSON.parse(String(init?.body)).messages[0].content, /第一人称/)
    return completion(copy)
  }, { DEEPSEEK_API_KEY: 'test' })
})

test('topic sources write complete copy from general knowledge, list fact checks and forbid invented experience', async () => {
  await mockProvider(async () => {
    const result = await generateStudioDraft(studioRequestSchema.parse({ kind: 'topic', text: '选题：实测 3 款 AI 选题工具\n切入角度：同题对比' }))
    assert.deepEqual([result.source.kind, result.source.url], ['topic', ''])
  }, async (request, init) => {
    assert.equal(String(request), 'https://api.deepseek.com/chat/completions')
    const body = JSON.parse(String(init?.body))
    assert.match(body.messages[0].content, /把提供的选题素材转成小红书图文草稿/)
    assert.match(body.messages[0].content, /用你掌握的通用知识写出可以直接发布的完整笔记/)
    assert.match(body.messages[0].content, /不虚构个人经历或场景/)
    assert.match(body.messages[0].content, /不写具体价格、版本号、Star 数/)
    assert.match(body.messages[0].content, /factChecks（字符串数组）/)
    assert.doesNotMatch(body.messages[0].content, /根据实际提供的正文和原图写/)
    assert.match(body.messages[1].content, /素材来源：选题\n来源作者（仅标注归属）：选题库\n来源标题：实测 3 款 AI 选题工具\n来源链接（仅标注归属，不作为创作主题）：无/)
    return completion(copy)
  }, { DEEPSEEK_API_KEY: 'test' })
  assert.doesNotThrow(() => validateStudioRequestUrl(studioRequestSchema.parse({ kind: 'topic', text: '选题：A' })))
})

test('detectImageType trusts file signatures only', () => {
  assert.equal(detectImageType(png), 'image/png')
  assert.equal(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg')
  assert.equal(detectImageType(new TextEncoder().encode('GIF89a....')), 'image/gif')
  assert.equal(detectImageType(new TextEncoder().encode('RIFF....WEBPVP8 ')), 'image/webp')
  assert.equal(detectImageType(new TextEncoder().encode('<html>not an image</html>')), null)
  assert.equal(detectImageType(new Uint8Array()), null)
})

test('screenshot uploads are validated, stored by id and served back', async () => {
  const stored = new Map<string, { bytes: Uint8Array; contentType: string }>()
  const routes = createStudioRoutes({ assets: {
    save: async (id, bytes, contentType) => { stored.set(id, { bytes, contentType }) },
    read: async (id) => stored.get(id) ? { body: stored.get(id)!.bytes, contentType: stored.get(id)!.contentType } : null,
  } })
  const upload = (blob: Blob, name = 'shot.png') => { const form = new FormData(); form.append('file', blob, name); return routes.request('/assets', { method: 'POST', body: form }) }

  const created = await upload(new Blob([png]))
  assert.equal(created.status, 201)
  const { data } = await created.json() as { data: { id: string } }
  assert.match(data.id, /^[0-9a-f-]{36}$/)
  const served = await routes.request(`/assets/${data.id}`)
  assert.deepEqual([served.status, served.headers.get('content-type'), served.headers.get('x-content-type-options')], [200, 'image/png', 'nosniff'])
  assert.deepEqual(new Uint8Array(await served.arrayBuffer()), new Uint8Array(png))

  assert.equal((await upload(new Blob(['<svg></svg>']), 'x.svg')).status, 400)
  assert.equal((await routes.request('/assets', { method: 'POST', body: new FormData() })).status, 400)
  assert.equal((await upload(new Blob([png, new Uint8Array(maxStudioAssetBytes)]))).status, 413)
  assert.equal((await routes.request('/assets/00000000-0000-4000-8000-000000000000')).status, 404)
  assert.equal((await routes.request('/assets/not-an-id')).status, 404)
  // 截图上传不受素材请求 64 KB 的限制，其他接口仍然受限
  assert.equal((await upload(new Blob([png, new Uint8Array(200 * 1024)]))).status, 201)
  assert.equal((await routes.request('/generate', { method: 'POST', body: 'a'.repeat(65537) })).status, 413)
})

test('screenshot routes report missing storage', async () => {
  const routes = createStudioRoutes()
  const form = new FormData(); form.append('file', new Blob([png]), 'shot.png')
  assert.equal((await routes.request('/assets', { method: 'POST', body: form })).status, 503)
  assert.equal((await routes.request('/assets/00000000-0000-4000-8000-000000000000')).status, 503)
})

test('image proxy serves GitHub repository images and still rejects other hosts', async () => {
  const github = 'https://raw.githubusercontent.com/helson-lin/FanBar/main/docs/screenshots/menu.jpg'
  await mockProvider(async () => {
    const response = await studioRoutes.request(`/image?url=${encodeURIComponent(github)}`)
    assert.deepEqual([response.status, response.headers.get('content-type')], [200, 'image/png'])
  }, async () => { throw new Error('should not call the model') }, {}, async (request, init) => {
    assert.equal(String(request), github)
    assert.equal(init?.redirect, 'error')
    return new Response(png)
  })
  for (const url of ['https://evil.example/x.png', 'https://raw.githubusercontent.com/o/r/main/logo.svg', 'http://raw.githubusercontent.com/o/r/main/a.png']) {
    assert.equal((await studioRoutes.request(`/image?url=${encodeURIComponent(url)}`)).status, 400, url)
  }
})

test('non-topic sources keep strict grounding and default to no fact checks', async () => {
  await mockProvider(async () => {
    const result = await generateStudioDraft(studioRequestSchema.parse({ kind: 'text', text: '原文' }))
    assert.deepEqual(result.copy.factChecks, [])
  }, async (_request, init) => {
    const body = JSON.parse(String(init?.body))
    assert.match(body.messages[0].content, /根据实际提供的正文和原图写/)
    assert.doesNotMatch(body.messages[0].content, /factChecks|通用知识/)
    return completion(copy)
  }, { DEEPSEEK_API_KEY: 'test' })
  await mockProvider(async () => {
    const result = await generateStudioDraft(studioRequestSchema.parse({ kind: 'topic', text: '选题：A' }))
    assert.deepEqual(result.copy.factChecks, ['A 组件库支持流式渲染'])
  }, async () => completion({ ...copy, factChecks: ['A 组件库支持流式渲染'] }), { DEEPSEEK_API_KEY: 'test' })
})

test('withResearch adds references for topics, falls back on failures and skips other sources', async () => {
  const topic = readTopicSourceFor({ text: '选题：Rare UI 怎么样' })
  const names = ['TAVILY_API_KEY', 'BRAVE_SEARCH_API_KEY', 'DEEPSEEK_API_KEY']
  const previous = names.map((name) => process.env[name])
  const originalFetch = globalThis.fetch
  try {
    names.forEach((name) => delete process.env[name])
    assert.match((await withResearch(topic)).warnings.join(), /没有配置网页搜索服务/)

    Object.assign(process.env, { TAVILY_API_KEY: 't', DEEPSEEK_API_KEY: 'd' })
    globalThis.fetch = async (input) => String(input).includes('chat/completions')
      ? Response.json({ choices: [{ message: { content: JSON.stringify({ queries: ['Rare UI'] }) } }] })
      : Response.json({ results: [{ title: 'Rare UI 文档', url: 'https://rareui.dev/docs', raw_content: 'Rare UI 是一个 React 组件库，提供动效丰富的组件。这是一段用于测试的较长资料正文，确保摘录长度超过最少字数的过滤门槛。' }] })
    const researched = await withResearch(topic)
    assert.deepEqual(researched.references, [{ title: 'Rare UI 文档', url: 'https://rareui.dev/docs' }])
    assert.match(researched.text, /\[1\] Rare UI 文档/)
    assert.match(researched.warnings.join(), /已检索 1 篇资料/)

    globalThis.fetch = async () => new Response('x', { status: 500 })
    const failed = await withResearch(topic)
    assert.deepEqual(failed.references, [])
    assert.match(failed.warnings.join(), /资料检索失败/)

    const text = { ...topic, kind: 'text' as const }
    assert.equal(await withResearch(text), text)
  } finally {
    globalThis.fetch = originalFetch
    names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index] })
  }
})

test('topic drafts with references tell the model to ground facts in them', async () => {
  await mockProvider(async () => {
    process.env.TAVILY_API_KEY = 't'
    try {
      const result = await generateStudioDraft(studioRequestSchema.parse({ kind: 'topic', text: '选题：Rare UI 怎么样' }))
      assert.equal(result.source.references.length, 1)
    } finally { delete process.env.TAVILY_API_KEY }
  }, async (request, init) => {
    const target = String(request)
    if (target === 'https://api.tavily.com/search') return json({ results: [{ title: 'Rare UI 文档', url: 'https://rareui.dev/docs', raw_content: 'Rare UI 是一个 React 组件库，提供动效丰富的组件。这是一段用于测试的较长资料正文，确保摘录长度超过最少字数的过滤门槛。' }] })
    const body = JSON.parse(String(init?.body))
    if (body.max_tokens === 300) return completion({ queries: ['Rare UI'], subjects: ['Rare UI'] })
    assert.match(body.messages[0].content, /具体事实以参考资料为准/)
    assert.match(body.messages[0].content, /不要把笔记写成泛泛的同类盘点/)
    assert.match(body.messages[1].content, /选题核心对象：Rare UI/)
    assert.match(body.messages[1].content, /\[1\]（直接相关） Rare UI 文档/)
    return completion(copy)
  }, { DEEPSEEK_API_KEY: 'test' })
})
