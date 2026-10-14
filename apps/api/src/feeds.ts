import { Hono, type Context } from 'hono'
import { z } from 'zod'
import {
  feedItemStatusSchema, feedItemUpdateSchema, feedSourceCreateSchema, feedSourceUpdateSchema,
  type FeedItem, type FeedItemStatus, type FeedJobKind, type FeedRun, type FeedSource, type FeedSourceCreate, type FeedSourceKind, type FeedSourceUpdate, type FeedStatus,
  topicCreateSchema, type Topic, type TopicCreate,
} from '@redscope/contracts'
import { collectSource as defaultCollectSource, normalizeSourceTarget } from './feed-collect.ts'
import { contentHash, type FeedEntry } from './feed-parse.ts'
import { pickFeedTopics, pickToTopicCreate, summarizeFeedItems, type ItemSummary, type PickCandidate, type PickedTopic, type SummaryInput } from './feed-ai.ts'
import { studioTextModel } from './studio-model.ts'

// 选题池的任务编排：采集（拉取 → 去重入库 → 摘要）与选题（候选内容 → 模型挑选 → 写入选题库），
// 以及定时调度和 HTTP 路由。任务在后台执行，同一时间只运行一个，前端轮询 /status 查看进度。

export type NewFeedItem = {
  sourceId: string
  sourceName: string
  sourceKind: FeedSourceKind
  contentHash: string
  title: string
  url: string
  author: string
  excerpt: string
  publishedAt: string | null
}

export type FeedStore = {
  listSources: () => Promise<FeedSource[]>
  createSource: (input: FeedSourceCreate) => Promise<{ source: FeedSource; created: boolean }>
  updateSource: (id: string, update: FeedSourceUpdate) => Promise<FeedSource | null>
  deleteSource: (id: string) => Promise<boolean>
  recordSourceFetch: (id: string, result: { error: string | null; newCount: number }) => Promise<void>
  /** 按 contentHash 去重插入，返回实际新增的条数。 */
  insertItems: (items: NewFeedItem[]) => Promise<number>
  listItems: (filter: { status?: FeedItemStatus; days: number; limit: number }) => Promise<FeedItem[]>
  getItem: (id: string) => Promise<FeedItem | null>
  updateItemStatus: (id: string, status: 'new' | 'ignored') => Promise<FeedItem | null>
  /** 待摘要的内容：没有摘要的；needRelevance 为 true 时也包括还没有相关度的待选内容。 */
  listUnsummarized: (limit: number, needRelevance: boolean) => Promise<FeedItem[]>
  /** 保存摘要与相关度；ignore 为 true 且内容仍为待选时改为已忽略。 */
  saveSummaries: (summaries: Array<ItemSummary & { ignore: boolean }>) => Promise<void>
  /** 渲染好的账号画像；画像为空时返回空字符串。 */
  loadAccountProfile: () => Promise<string>
  /** 最近 hours 小时内采集、状态为 new 的内容，附带信息源权重，按权重和时间降序。 */
  listCandidates: (hours: number, limit: number) => Promise<Array<FeedItem & { weight: number }>>
  markPicked: (itemIds: string[], topicId: string) => Promise<void>
  startRun: (kind: FeedJobKind, trigger: FeedRun['trigger']) => Promise<FeedRun>
  finishRun: (id: string, result: Pick<FeedRun, 'status' | 'stats' | 'error'>) => Promise<void>
  lastRun: (kind: FeedJobKind) => Promise<FeedRun | null>
  failInterruptedRuns: () => Promise<void>
  loadPickContext: () => Promise<{ accountContext: string; recentTopics: string[]; pillars: string[] }>
  createTopic: (input: TopicCreate) => Promise<{ topic: Topic; created: boolean }>
}

export type FeedDeps = {
  collectSource: (source: FeedSource, now: Date) => Promise<FeedEntry[]>
  summarize: (items: SummaryInput[], accountProfile: string) => Promise<ItemSummary[]>
  pick: (candidates: PickCandidate[], context: { accountContext: string; recentTopics: string[]; pillars: string[] }) => Promise<PickedTopic[]>
  modelConfigured: () => boolean
  now: () => Date
}

export const defaultFeedDeps: FeedDeps = {
  collectSource: defaultCollectSource,
  summarize: summarizeFeedItems,
  pick: pickFeedTopics,
  modelConfigured: () => Boolean(studioTextModel().key),
  now: () => new Date(),
}

/** 同时采集的信息源数。 */
export const collectConcurrency = 3
/** 每次采集后最多摘要的条数（控制模型成本）。 */
export const maxSummariesPerRun = 40

/**
 * 读取自动忽略的相关度阈值：相关度低于该值的新内容在摘要后自动忽略。
 * @returns FEED_MIN_RELEVANCE 截到 0-10 的整数；未设置或不是数字时为 4；为 0 时相当于关闭自动忽略。
 */
export function minRelevance(): number {
  const value = Number(process.env.FEED_MIN_RELEVANCE ?? 4)
  return Number.isFinite(value) ? Math.min(10, Math.max(0, Math.floor(value))) : 4
}
/** 选题候选内容的时间窗口（小时）与条数上限。 */
export const candidateWindowHours = 72
export const maxCandidates = 60

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500)

/**
 * 把一个信息源取回的条目转换成待入库内容，并按 contentHash 去掉同批重复。
 * @param source 信息源。
 * @param entries collectSource 的结果。
 * @returns 待入库内容（保持原顺序，重复链接只保留第一条）。
 */
export function entriesToItems(source: Pick<FeedSource, 'id' | 'name' | 'kind'>, entries: FeedEntry[]): NewFeedItem[] {
  const seen = new Set<string>()
  return entries.flatMap((entry) => {
    const hash = contentHash(entry.url)
    if (seen.has(hash)) return []
    seen.add(hash)
    return [{ sourceId: source.id, sourceName: source.name, sourceKind: source.kind, contentHash: hash, title: entry.title, url: entry.url, author: entry.author, excerpt: entry.text, publishedAt: entry.publishedAt }]
  })
}

/**
 * 执行一次采集：并发读取所有启用的信息源（或只读取指定的一个）、去重入库、记录每个源的结果，配置了模型时再为新内容写摘要；
 * 填写了账号画像时同时打相关度，低于 minRelevance() 的待选内容自动忽略（之前没打过相关度的待选内容也会补打）。
 * @param store 数据访问。
 * @param deps 外部依赖（采集、摘要、时钟），测试时可替换。
 * @param sourceId 可选，只采集这个信息源（手动触发单个源时使用，停用的源也会采集）；不存在时 sources 为 0。
 * @returns 运行统计（含 summarized 摘要数、autoIgnored 自动忽略数）与错误摘要：所有源都失败时 status 为 failed；摘要失败只写进 error，不影响 status。
 * @remarks 会写入 feed_items 与 feed_sources；单个信息源失败不影响其他源。
 */
export async function runCollect(store: FeedStore, deps: FeedDeps, sourceId?: string): Promise<Pick<FeedRun, 'status' | 'stats' | 'error'>> {
  const now = deps.now()
  const sources = (await store.listSources()).filter((source) => sourceId ? source.id === sourceId : source.enabled)
  const stats = { sources: sources.length, fetched: 0, inserted: 0, summarized: 0, autoIgnored: 0, failedSources: 0 }
  const errors: string[] = []
  const queue = [...sources]
  await Promise.all(Array.from({ length: Math.min(collectConcurrency, queue.length) }, async () => {
    for (let source = queue.shift(); source; source = queue.shift()) {
      try {
        const items = entriesToItems(source, await deps.collectSource(source, now))
        const inserted = await store.insertItems(items)
        stats.fetched += items.length
        stats.inserted += inserted
        await store.recordSourceFetch(source.id, { error: null, newCount: inserted })
      } catch (error) {
        stats.failedSources += 1
        errors.push(`${source.name}：${errorText(error)}`)
        await store.recordSourceFetch(source.id, { error: errorText(error), newCount: 0 })
      }
    }
  }))
  if (deps.modelConfigured()) {
    try {
      const profile = await store.loadAccountProfile()
      const pending = await store.listUnsummarized(maxSummariesPerRun, Boolean(profile))
      if (pending.length) {
        const threshold = minRelevance()
        const summaries = (await deps.summarize(pending.map((item) => ({ id: item.id, title: item.title, excerpt: item.excerpt, sourceName: item.sourceName })), profile))
          .map((summary) => ({ ...summary, ignore: summary.relevance !== null && summary.relevance < threshold }))
        // pending 里都是待选内容，标记为 ignore 的都会被自动忽略
        stats.autoIgnored = summaries.filter((summary) => summary.ignore).length
        await store.saveSummaries(summaries)
        stats.summarized = summaries.length
      }
    } catch (error) {
      errors.push(`摘要：${errorText(error)}`)
    }
  }
  return { status: sources.length > 0 && stats.failedSources === sources.length ? 'failed' : 'succeeded', stats, error: errors.length ? errors.join('\n').slice(0, 2000) : null }
}

/**
 * 执行一次选题：取最近 candidateWindowHours 小时的待选内容交给模型，把挑出的选题写入选题库并标记相关内容为已选。
 * @param store 数据访问。
 * @param deps 外部依赖，测试时可替换。
 * @returns 运行统计（candidates 候选数、topics 新建选题数、duplicates 与已有选题重名数）。
 * @throws Error 未配置模型或模型请求失败时（由任务执行器记为失败）。
 */
export async function runPick(store: FeedStore, deps: FeedDeps): Promise<Pick<FeedRun, 'status' | 'stats' | 'error'>> {
  if (!deps.modelConfigured()) throw new Error('请配置 DEEPSEEK_API_KEY 或 CONTENT_AI_API_KEY 后使用 AI 选题')
  const rows = await store.listCandidates(candidateWindowHours, maxCandidates)
  const stats = { candidates: rows.length, topics: 0, duplicates: 0 }
  if (!rows.length) return { status: 'succeeded', stats, error: null }
  const candidates: PickCandidate[] = rows.map((item) => ({ id: item.id, title: item.title, url: item.url, summary: item.summary ?? item.excerpt, sourceName: item.sourceName, weight: item.weight }))
  const picks = await deps.pick(candidates, await store.loadPickContext())
  for (const pick of picks) {
    const { topic, created } = await store.createTopic(pickToTopicCreate(pick, candidates))
    if (!created) { stats.duplicates += 1; continue }
    stats.topics += 1
    await store.markPicked(pick.itemIds, topic.id)
  }
  return { status: 'succeeded', stats, error: null }
}

/**
 * 把一条采集内容直接转换成选题（手动加入选题库时使用）。
 * @param item 采集内容。
 * @returns 来源为 feed、没有评分的 TopicCreate：标题取原标题（最多 100 字），rationale 为中文摘要（没有时用原文摘录），来源链接为原文。
 */
export function itemToTopicCreate(item: Pick<FeedItem, 'title' | 'url' | 'summary' | 'excerpt' | 'sourceName'>): TopicCreate {
  return topicCreateSchema.parse({
    title: item.title.slice(0, 100),
    rationale: `${item.sourceName}：${item.summary ?? item.excerpt}`.slice(0, 2000),
    source: 'feed',
    sourceLinks: [{ title: item.title.slice(0, 300), url: item.url }],
  })
}

/**
 * 判断定时任务这次是否应该自动选题：每个自然日（Asia/Shanghai）只自动选一次，且要到 pickHour 点之后。
 * @param lastPick 最近一次选题运行（任何触发方式），可为 null。
 * @param now 当前时间。
 * @param pickHour 北京时间的小时（0-23）。
 * @returns 应该选题时返回 true；今天已经成功或正在选过题时返回 false（失败的运行不算）。
 */
export function shouldAutoPick(lastPick: Pick<FeedRun, 'status' | 'startedAt'> | null, now: Date, pickHour: number): boolean {
  const shanghai = (date: Date) => new Date(date.getTime() + 8 * 3_600_000)
  const local = shanghai(now)
  if (local.getUTCHours() < pickHour) return false
  if (!lastPick || lastPick.status === 'failed') return true
  return shanghai(new Date(lastPick.startedAt)).toISOString().slice(0, 10) !== local.toISOString().slice(0, 10)
}

export type FeedRunner = {
  /** 正在运行的任务类型。 */
  running: () => FeedJobKind | null
  /** 正在单独采集的信息源 id；全量采集、选题或空闲时为 null。 */
  runningSourceId: () => string | null
  /**
   * 启动任务；已有任务在运行时返回 false。返回的 promise 在任务结束后 resolve（不会 reject）。
   * options.sourceId 只对采集有效，表示只采集这个信息源。
   */
  start: (kind: FeedJobKind, trigger: FeedRun['trigger'], options?: { sourceId?: string }) => { started: boolean; done: Promise<void> }
}

/**
 * 创建串行任务执行器：同一时间只运行一个采集或选题任务，并把每次运行记录到 feed_runs。
 * @param store 数据访问。
 * @param deps 外部依赖。
 * @returns FeedRunner。任务内的异常被记为失败的运行，不会抛出到调用方。
 */
export function createFeedRunner(store: FeedStore, deps: FeedDeps = defaultFeedDeps): FeedRunner {
  let current: FeedJobKind | null = null
  let currentSourceId: string | null = null
  return {
    running: () => current,
    runningSourceId: () => currentSourceId,
    start(kind, trigger, options = {}) {
      if (current) return { started: false, done: Promise.resolve() }
      current = kind
      currentSourceId = kind === 'collect' ? options.sourceId ?? null : null
      const done = (async () => {
        let run: FeedRun | null = null
        try {
          run = await store.startRun(kind, trigger)
          const result = kind === 'collect' ? await runCollect(store, deps, currentSourceId ?? undefined) : await runPick(store, deps)
          await store.finishRun(run.id, result)
        } catch (error) {
          console.error(`feed ${kind} failed`, error)
          if (run) await store.finishRun(run.id, { status: 'failed', stats: {}, error: errorText(error) }).catch(() => undefined)
        } finally {
          current = null
          currentSourceId = null
        }
      })()
      return { started: true, done }
    },
  }
}

let nextCollectAt: Date | null = null

/**
 * 读取每天自动选题的北京时间小时。
 * @returns FEED_PICK_HOUR 截到 0-23 的整数；未设置或不是数字时为 8。
 */
export function autoPickHour(): number {
  const value = Number(process.env.FEED_PICK_HOUR ?? 8)
  return Number.isFinite(value) ? Math.min(23, Math.max(0, Math.floor(value))) : 8
}

/**
 * 启动选题池定时任务：每 FEED_COLLECT_INTERVAL_MINUTES 分钟（默认 60，设为 0 关闭）采集一次，
 * 采集后按 shouldAutoPick 判断是否自动选题（FEED_PICK_HOUR，默认北京时间 8 点；未配置模型时不选题）。
 * @param store 数据访问。
 * @param runner 任务执行器（与路由共用，保证不并发）。
 * @param deps 外部依赖。
 * @remarks 启动时把上次进程退出时未结束的运行标记为失败；定时器不阻止进程退出。
 */
export async function startFeedScheduler(store: FeedStore, runner: FeedRunner, deps: FeedDeps = defaultFeedDeps) {
  await store.failInterruptedRuns()
  const minutes = Number(process.env.FEED_COLLECT_INTERVAL_MINUTES ?? 60)
  if (!Number.isFinite(minutes) || minutes <= 0) {
    console.log('feed collection schedule disabled: FEED_COLLECT_INTERVAL_MINUTES is 0')
    return
  }
  const pickHour = autoPickHour()
  const interval = Math.max(10, minutes) * 60_000
  const schedule = (delay: number) => {
    nextCollectAt = new Date(Date.now() + delay)
    setTimeout(async () => {
      await runner.start('collect', 'schedule').done
      if (deps.modelConfigured() && shouldAutoPick(await store.lastRun('pick').catch(() => null), deps.now(), pickHour)) {
        await runner.start('pick', 'schedule').done
      }
      schedule(interval)
    }, delay).unref()
  }
  // 首次在启动 1 分钟后运行，避免和启动时的迁移、同步抢资源
  schedule(60_000)
}

/**
 * 读取选题池状态。
 * @param store 数据访问。
 * @param runner 任务执行器。
 * @param deps 外部依赖（用于判断是否配置了模型）。
 * @returns 正在运行的任务（及单独采集的信息源）、最近一次采集与选题、下次定时采集时间、自动选题小时和模型配置情况。
 */
export async function readFeedStatus(store: FeedStore, runner: FeedRunner, deps: FeedDeps): Promise<FeedStatus> {
  const [lastCollect, lastPick] = await Promise.all([store.lastRun('collect'), store.lastRun('pick')])
  return { running: runner.running(), runningSourceId: runner.runningSourceId(), lastCollect, lastPick, nextCollectAt: nextCollectAt?.toISOString() ?? null, autoPickHour: autoPickHour(), modelConfigured: deps.modelConfigured() }
}

const idSchema = z.string().uuid()

/**
 * 创建选题池路由：
 * GET /status；GET/POST /sources、PATCH/DELETE /sources/:id；GET /items（?status=new|picked|ignored，?days=1-30，默认 7）、PATCH /items/:id；
 * POST /items/:id/topic 把内容加入选题库并标记为已选（已选过的返回原选题 id，与已有选题重名时 created=false）；
 * POST /collect 与 POST /pick 在后台启动任务（202），POST /sources/:id/collect 只采集一个信息源（停用的也可以），已有任务运行时返回 409。
 * @param store 数据访问。
 * @param runner 任务执行器。
 * @param deps 外部依赖。
 * @returns Hono 子应用。
 * @remarks 新建信息源时校验并规范化 target，同类型同目标重复添加返回已有信息源（created=false）。
 */
export function createFeedRoutes(store: FeedStore, runner: FeedRunner, deps: FeedDeps = defaultFeedDeps) {
  const startJob = (kind: FeedJobKind) => async (context: Context) => {
    if (kind === 'pick' && !deps.modelConfigured()) return context.json({ error: '请配置 DEEPSEEK_API_KEY 或 CONTENT_AI_API_KEY 后使用 AI 选题' }, 400)
    if (kind === 'collect' && !(await store.listSources()).some((source) => source.enabled)) return context.json({ error: '请先添加并启用至少一个信息源' }, 400)
    if (!runner.start(kind, 'manual').started) return context.json({ error: '已有采集或选题任务在运行，请稍后再试' }, 409)
    return context.json({ data: await readFeedStatus(store, runner, deps) }, 202)
  }
  return new Hono()
    .get('/status', async (context) => context.json({ data: await readFeedStatus(store, runner, deps) }))
    .get('/sources', async (context) => context.json({ data: await store.listSources() }))
    .post('/sources', async (context) => {
      const parsed = feedSourceCreateSchema.safeParse(await context.req.json().catch(() => null))
      if (!parsed.success) return context.json({ error: '信息源格式不正确', details: parsed.error.flatten() }, 400)
      let target: string
      try { target = normalizeSourceTarget(parsed.data.kind, parsed.data.target) } catch (error) { return context.json({ error: errorText(error) }, 400) }
      const { source, created } = await store.createSource({ ...parsed.data, target })
      return context.json({ data: source, created }, created ? 201 : 200)
    })
    .patch('/sources/:id', async (context) => {
      const id = context.req.param('id')
      if (!idSchema.safeParse(id).success) return context.json({ error: '未找到对应信息源' }, 404)
      const parsed = feedSourceUpdateSchema.safeParse(await context.req.json().catch(() => null))
      if (!parsed.success) return context.json({ error: '信息源格式不正确', details: parsed.error.flatten() }, 400)
      const source = await store.updateSource(id, parsed.data)
      return source ? context.json({ data: source }) : context.json({ error: '未找到对应信息源' }, 404)
    })
    .post('/sources/:id/collect', async (context) => {
      const id = context.req.param('id')
      if (!idSchema.safeParse(id).success || !(await store.listSources()).some((source) => source.id === id)) return context.json({ error: '未找到对应信息源' }, 404)
      if (!runner.start('collect', 'manual', { sourceId: id }).started) return context.json({ error: '已有采集或选题任务在运行，请稍后再试' }, 409)
      return context.json({ data: await readFeedStatus(store, runner, deps) }, 202)
    })
    .delete('/sources/:id', async (context) => {
      const id = context.req.param('id')
      if (!idSchema.safeParse(id).success || !(await store.deleteSource(id))) return context.json({ error: '未找到对应信息源' }, 404)
      return context.body(null, 204)
    })
    .get('/items', async (context) => {
      const status = context.req.query('status')
      const parsedStatus = status === undefined ? undefined : feedItemStatusSchema.safeParse(status)
      if (parsedStatus && !parsedStatus.success) return context.json({ error: '内容状态不正确' }, 400)
      const days = Number(context.req.query('days') ?? 7)
      if (!Number.isInteger(days) || days < 1 || days > 30) return context.json({ error: 'days 需要是 1-30 的整数' }, 400)
      return context.json({ data: await store.listItems({ status: parsedStatus?.data, days, limit: 200 }) })
    })
    .patch('/items/:id', async (context) => {
      const id = context.req.param('id')
      if (!idSchema.safeParse(id).success) return context.json({ error: '未找到对应内容' }, 404)
      const parsed = feedItemUpdateSchema.safeParse(await context.req.json().catch(() => null))
      if (!parsed.success) return context.json({ error: '内容状态不正确' }, 400)
      const item = await store.updateItemStatus(id, parsed.data.status)
      return item ? context.json({ data: item }) : context.json({ error: '未找到对应内容' }, 404)
    })
    .post('/items/:id/topic', async (context) => {
      const id = context.req.param('id')
      const item = idSchema.safeParse(id).success ? await store.getItem(id) : null
      if (!item) return context.json({ error: '未找到对应内容' }, 404)
      if (item.status === 'picked' && item.topicId) return context.json({ data: { topicId: item.topicId, created: false } })
      const { topic, created } = await store.createTopic(itemToTopicCreate(item))
      await store.markPicked([item.id], topic.id)
      return context.json({ data: { topicId: topic.id, created } }, created ? 201 : 200)
    })
    .post('/collect', startJob('collect'))
    .post('/pick', startJob('pick'))
}
