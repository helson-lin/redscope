import { feedItemSchema, feedItemListSchema, feedSourceSchema, feedSourceListSchema, feedStatusSchema, type FeedItemStatus, type FeedJobKind, type FeedSourceCreateInput, type FeedSourceUpdate, accountProfileSchema, type AccountProfileUpdate, studioDraftSummarySchema, studioDraftSummaryListSchema, studioStoredDraftSchema, type StudioStoredDraft, studioDraftRecordSchema, trackedDraftListSchema, type StudioDraftRecordInput, topicListSchema, topicSchema, type TopicCreateInput, type TopicStatus, type TopicUpdate, appSettingsSchema, type AppSettingsUpdate, contentItemGrowthListSchema, contentItemSchema, contentItemSnapshotListSchema, importSummaryListSchema, noteDetailSummarySchema, type ContentItem, type ContentItemUpdate, xhsConnectionSchema, xhsImportResultSchema, xhsLoginAttemptSchema, type XhsImportResult } from '@redscope/contracts'

type ImportResponse = {
  data: XhsImportResult
}

async function parseResponse(response: Response) {
  if (response.ok) return response
  const body = await response.json().catch(() => null) as { error?: string } | null
  throw new Error(body?.error ?? `请求失败（${response.status}）`)
}

export async function saveImport(data: XhsImportResult, file: File) {
  const body = new FormData()
  body.append('file', file)
  body.append('payload', JSON.stringify(data))
  const response = await parseResponse(await fetch('/api/imports', {
    method: 'POST',
    body,
  }))
  const responseBody = await response.json() as ImportResponse
  return xhsImportResultSchema.parse(responseBody.data)
}

export async function fetchLatestImport(source?: XhsImportResult['source']) {
  const query = source ? `?source=${encodeURIComponent(source)}` : ''
  const response = await fetch(`/api/imports/latest${query}`)
  if (response.status === 404) return null
  await parseResponse(response)
  const body = await response.json() as ImportResponse
  return xhsImportResultSchema.parse(body.data)
}

export async function fetchImports() {
  const response = await fetch('/api/imports')
  await parseResponse(response)
  const body = await response.json() as { data: unknown }
  return importSummaryListSchema.parse(body.data)
}

export async function fetchContentItemTimeline(itemId: string) {
  const response = await fetch(`/api/content-items/${encodeURIComponent(itemId)}/timeline`)
  if (response.status === 404) return []
  await parseResponse(response)
  const body = await response.json() as { data: unknown }
  return contentItemSnapshotListSchema.parse(body.data)
}

export async function fetchContentGrowth(importId: string) {
  const response = await parseResponse(await fetch(`/api/imports/${encodeURIComponent(importId)}/content-growth`))
  const body = await response.json() as { data: unknown }
  return contentItemGrowthListSchema.parse(body.data)
}

export async function fetchContentItemNoteDetail(itemId: string) {
  const response = await fetch(`/api/content-items/${encodeURIComponent(itemId)}/note-detail`)
  if (response.status === 404) return null
  await parseResponse(response)
  const body = await response.json() as { data: unknown }
  return noteDetailSummarySchema.parse(body.data)
}

export function contentCoverUrl(importId: string, item: ContentItem) {
  const base = `/api/imports/${encodeURIComponent(importId)}/content-items/${encodeURIComponent(item.id)}/cover`
  return item.cover ? `${base}?v=${item.cover.sha256}` : base
}

export async function updateContentItem(importId: string, itemId: string, update: ContentItemUpdate, cover?: File) {
  const body = new FormData()
  body.append('payload', JSON.stringify(update))
  if (cover) body.append('cover', cover)
  const response = await parseResponse(await fetch(`/api/imports/${encodeURIComponent(importId)}/content-items/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    body,
  }))
  const responseBody = await response.json() as { data: ContentItem }
  return contentItemSchema.parse(responseBody.data)
}

export async function fetchContentItem(importId: string, itemId: string) {
  const response = await fetch(`/api/imports/${encodeURIComponent(importId)}/content-items/${encodeURIComponent(itemId)}`)
  await parseResponse(response)
  const body = await response.json() as { data: ContentItem }
  return contentItemSchema.parse(body.data)
}

export async function analyzeContentItem(importId: string, itemId: string) {
  const response = await parseResponse(await fetch(`/api/imports/${encodeURIComponent(importId)}/content-items/${encodeURIComponent(itemId)}/analyze`, {
    method: 'POST',
  }))
  const body = await response.json() as { data: ContentItem }
  return contentItemSchema.parse(body.data)
}

export async function fetchXhsConnection() {
  const response = await parseResponse(await fetch('/api/xhs/connection'))
  const body = await response.json() as { data: unknown }
  return xhsConnectionSchema.parse(body.data)
}

export async function disconnectXhs() {
  const response = await parseResponse(await fetch('/api/xhs/connection', { method: 'DELETE' }))
  const body = await response.json() as { data: unknown }
  return xhsConnectionSchema.parse(body.data)
}

export async function startXhsLogin() {
  const response = await parseResponse(await fetch('/api/xhs/login', { method: 'POST' }))
  const body = await response.json() as { data: unknown }
  return xhsLoginAttemptSchema.parse(body.data)
}

export async function pollXhsLogin(attemptId: string) {
  const response = await parseResponse(await fetch(`/api/xhs/login/${encodeURIComponent(attemptId)}`))
  const body = await response.json() as { data: unknown }
  return xhsLoginAttemptSchema.parse(body.data)
}

export async function triggerXhsSync() {
  const response = await parseResponse(await fetch('/api/xhs/sync', { method: 'POST' }))
  const body = await response.json() as { data: unknown }
  return xhsConnectionSchema.parse(body.data)
}

export async function triggerXhsNoteSync(itemId: string) {
  const response = await parseResponse(await fetch(`/api/xhs/notes/${encodeURIComponent(itemId)}/sync`, { method: 'POST' }))
  const body = await response.json() as { data: unknown }
  return xhsConnectionSchema.parse(body.data)
}

export type AccountChatMessage = {
  role: 'user' | 'assistant'
  content: string
}

type AccountChatInput = {
  messages: AccountChatMessage[]
  accountMetrics?: Record<string, number>
  contentItems: ContentItem[]
  selectedItemIds: string[]
}

function accountChatBody(input: AccountChatInput) {
  return JSON.stringify({
      ...input,
      contentItems: input.contentItems.slice(0, 100).map((item) => ({
        id: item.id,
        title: item.title,
        publishedAt: item.publishedAt,
        contentType: item.contentType,
        impressions: item.impressions,
        views: item.views,
        coverClickRate: item.coverClickRate,
        likes: item.likes,
        comments: item.comments,
        favorites: item.favorites,
        shares: item.shares,
        followersGained: item.followersGained,
        averageWatchSeconds: item.averageWatchSeconds,
        tags: item.tags,
      })),
    })
}

export async function askAccountAssistant(input: AccountChatInput) {
  const response = await parseResponse(await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: accountChatBody(input),
  }))
  const body = await response.json() as { data: { content: string } }
  return body.data.content
}

export async function streamAccountAssistant(input: AccountChatInput, onDelta: (delta: string) => void, signal?: AbortSignal) {
  const response = await parseResponse(await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: accountChatBody(input),
    signal,
  }))
  if (!response.body) throw new Error('AI 服务没有返回流式内容')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let completed = false
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let eventEnd: number
      while ((eventEnd = buffer.indexOf('\n\n')) !== -1) {
        const raw = buffer.slice(0, eventEnd).replace(/\r/g, '')
        buffer = buffer.slice(eventEnd + 2)
        const name = raw.match(/^event: (.+)$/m)?.[1]
        const data = raw.match(/^data: (.+)$/m)?.[1]
        if (!name || !data) continue
        let payload: { content?: string; message?: string }
        try {
          payload = JSON.parse(data)
        } catch {
          throw new Error('AI 流式响应格式不正确')
        }
        if (name === 'error') throw new Error(payload.message || 'AI 回复中断，请重试')
        if (name === 'done') completed = true
        if (name === 'delta' && payload.content) {
          content += payload.content
          onDelta(payload.content)
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  if (!completed) throw new Error('AI 回复意外中断，请重试')
  if (!content.trim()) throw new Error('AI 返回内容为空')
  return content.trim()
}

export async function fetchSettings() {
  const response = await parseResponse(await fetch('/api/settings'))
  const body = await response.json() as { data: unknown }
  return appSettingsSchema.parse(body.data)
}

export async function updateSettings(update: AppSettingsUpdate) {
  const response = await parseResponse(await fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  }))
  const body = await response.json() as { data: unknown }
  return appSettingsSchema.parse(body.data)
}

export async function testWebhook(webhookUrl: string) {
  await parseResponse(await fetch('/api/settings/webhook/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ webhookUrl }),
  }))
}

/**
 * 读取账号画像。
 * @returns 已校验的账号画像；尚未填写时各字段为空、updatedAt 为 null。
 * @throws Error 请求失败（带服务端错误信息）或响应格式不符时。
 */
export async function fetchAccountProfile() {
  const response = await parseResponse(await fetch('/api/account-profile'))
  const body = await response.json() as { data: unknown }
  return accountProfileSchema.parse(body.data)
}

/**
 * 部分更新账号画像，未提供的字段保持原值。
 * @param update 要修改的字段。
 * @returns 更新后的完整账号画像。
 * @throws Error 校验失败、请求失败（带服务端错误信息）或响应格式不符时。
 */
export async function updateAccountProfile(update: AccountProfileUpdate) {
  const response = await parseResponse(await fetch('/api/account-profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  }))
  const body = await response.json() as { data: unknown }
  return accountProfileSchema.parse(body.data)
}

/**
 * 读取选题列表（按最近更新排序）。
 * @param status 可选，只返回该状态的选题。
 * @returns 已校验的选题列表。
 * @throws Error 请求失败（带服务端错误信息）或响应格式不符时。
 */
export async function fetchTopics(status?: TopicStatus) {
  const response = await parseResponse(await fetch(status ? `/api/topics?status=${status}` : '/api/topics'))
  const body = await response.json() as { data: unknown }
  return topicListSchema.parse(body.data)
}

/**
 * 加入选题；与未放弃的选题重名时服务端不新建，返回已有选题。
 * @param input 选题内容，pillar 必须是账号画像中的内容支柱。
 * @returns topic 为新建或已有的选题，created 表示是否新建。
 * @throws Error 校验失败、支柱不存在、请求失败或响应格式不符时。
 */
export async function createTopic(input: TopicCreateInput) {
  const response = await parseResponse(await fetch('/api/topics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }))
  const body = await response.json() as { data: unknown; created: boolean }
  return { topic: topicSchema.parse(body.data), created: body.created === true }
}

/**
 * 部分更新选题。
 * @param id 选题 id。
 * @param update 要修改的字段。
 * @returns 更新后的选题。
 * @throws Error 选题不存在、重名、支柱不存在、请求失败或响应格式不符时。
 */
export async function updateTopic(id: string, update: TopicUpdate) {
  const response = await parseResponse(await fetch(`/api/topics/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  }))
  const body = await response.json() as { data: unknown }
  return topicSchema.parse(body.data)
}

/**
 * 删除选题。
 * @param id 选题 id。
 * @throws Error 选题不存在或请求失败时。
 */
export async function deleteTopic(id: string) {
  await parseResponse(await fetch(`/api/topics/${encodeURIComponent(id)}`, { method: 'DELETE' }))
}

/**
 * 读取选题池状态（正在运行的任务、最近一次采集与选题、下次定时采集时间、是否配置了模型）。
 * @returns 已校验的状态。
 * @throws Error 请求失败或响应格式不符时。
 */
export async function fetchFeedStatus() {
  const response = await parseResponse(await fetch('/api/feeds/status'))
  return feedStatusSchema.parse(((await response.json()) as { data: unknown }).data)
}

/**
 * 读取全部信息源（按添加时间排序）。
 * @returns 已校验的信息源列表。
 * @throws Error 请求失败或响应格式不符时。
 */
export async function fetchFeedSources() {
  const response = await parseResponse(await fetch('/api/feeds/sources'))
  return feedSourceListSchema.parse(((await response.json()) as { data: unknown }).data)
}

/**
 * 添加信息源；同类型同目标已存在时服务端不新建，返回已有信息源。
 * @param input 类型、目标、名称和可选权重（默认 3）。
 * @returns source 为新建或已有的信息源，created 表示是否新建。
 * @throws Error 目标格式不正确（服务端给出正确写法）、请求失败或响应格式不符时。
 */
export async function createFeedSource(input: FeedSourceCreateInput) {
  const response = await parseResponse(await fetch('/api/feeds/sources', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }))
  const body = await response.json() as { data: unknown; created: boolean }
  return { source: feedSourceSchema.parse(body.data), created: body.created === true }
}

/**
 * 修改信息源的名称、权重或启用状态。
 * @param id 信息源 id。
 * @param update 要修改的字段。
 * @returns 更新后的信息源。
 * @throws Error 信息源不存在、请求失败或响应格式不符时。
 */
export async function updateFeedSource(id: string, update: FeedSourceUpdate) {
  const response = await parseResponse(await fetch(`/api/feeds/sources/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  }))
  return feedSourceSchema.parse(((await response.json()) as { data: unknown }).data)
}

/**
 * 在后台只采集一个信息源（停用的信息源也可以手动采集）。
 * @param id 信息源 id。
 * @returns 启动后的选题池状态（running 为 collect，runningSourceId 为该信息源）。
 * @throws Error 信息源不存在、已有任务在运行（409）或请求失败时。
 */
export async function collectFeedSource(id: string) {
  const response = await parseResponse(await fetch(`/api/feeds/sources/${encodeURIComponent(id)}/collect`, { method: 'POST' }))
  return feedStatusSchema.parse(((await response.json()) as { data: unknown }).data)
}

/**
 * 删除信息源；已采集的内容保留。
 * @param id 信息源 id。
 * @throws Error 信息源不存在或请求失败时。
 */
export async function deleteFeedSource(id: string) {
  await parseResponse(await fetch(`/api/feeds/sources/${encodeURIComponent(id)}`, { method: 'DELETE' }))
}

/**
 * 读取最近采集的内容（按发布时间倒序，最多 200 条）。
 * @param options.status 可选，只返回该状态的内容。
 * @param options.days 时间范围（1-30 天），默认 7。
 * @returns 已校验的内容列表。
 * @throws Error 请求失败或响应格式不符时。
 */
export async function fetchFeedItems(options: { status?: FeedItemStatus; days?: number } = {}) {
  const query = new URLSearchParams()
  if (options.status) query.set('status', options.status)
  if (options.days) query.set('days', String(options.days))
  const response = await parseResponse(await fetch(`/api/feeds/items${query.size ? `?${query}` : ''}`))
  return feedItemListSchema.parse(((await response.json()) as { data: unknown }).data)
}

/**
 * 忽略或恢复一条内容；已被选成选题的内容不会被修改。
 * @param id 内容 id。
 * @param status ignored 忽略，new 恢复为待选。
 * @returns 服务端的最新内容。
 * @throws Error 内容不存在、请求失败或响应格式不符时。
 */
export async function updateFeedItem(id: string, status: 'new' | 'ignored') {
  const response = await parseResponse(await fetch(`/api/feeds/items/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  }))
  return feedItemSchema.parse(((await response.json()) as { data: unknown }).data)
}

/**
 * 把一条采集内容加入选题库，并标记为已选。
 * @param id 内容 id。
 * @returns topicId 为新建或已有选题的 id；created 为 false 表示内容已经是选题，或选题库已有同名选题。
 * @throws Error 内容不存在或请求失败时。
 */
export async function promoteFeedItem(id: string) {
  const response = await parseResponse(await fetch(`/api/feeds/items/${encodeURIComponent(id)}/topic`, { method: 'POST' }))
  const body = await response.json() as { data: { topicId: string; created: boolean } }
  return { topicId: String(body.data.topicId), created: body.data.created === true }
}

/**
 * 在后台启动采集或 AI 选题任务。
 * @param kind collect 立即采集，pick 立即 AI 选题。
 * @returns 启动后的选题池状态（running 为该任务）。
 * @throws Error 没有启用的信息源、未配置模型、已有任务在运行（409）或请求失败时。
 */
export async function startFeedJob(kind: FeedJobKind) {
  const response = await parseResponse(await fetch(`/api/feeds/${kind}`, { method: 'POST' }))
  return feedStatusSchema.parse(((await response.json()) as { data: unknown }).data)
}

/**
 * 在服务端记录（或更新）内容工坊草稿，用于发布后按标题关联笔记。
 * @param input 草稿信息，见 studioDraftRecordInput。
 * @returns 保存后的记录。
 * @throws Error 请求失败（带服务端错误信息）或响应格式不符时。
 */
export async function recordStudioDraft(input: StudioDraftRecordInput) {
  const response = await parseResponse(await fetch('/api/published', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }))
  const body = await response.json() as { data: unknown }
  return studioDraftRecordSchema.parse(body.data)
}

/**
 * 读取发布追踪列表（含已关联笔记的表现数据）。
 * @returns 按导出时间倒序的草稿记录。
 * @throws Error 请求失败或响应格式不符时。
 */
export async function fetchTrackedDrafts() {
  const response = await parseResponse(await fetch('/api/published'))
  const body = await response.json() as { data: unknown }
  return trackedDraftListSchema.parse(body.data)
}

/**
 * 立即按最新笔记列表为待发布的草稿匹配笔记。
 * @returns 本次新关联与新建议的数量。
 * @throws Error 请求失败时。
 */
export async function matchTrackedDrafts() {
  const response = await parseResponse(await fetch('/api/published/match', { method: 'POST' }))
  const body = await response.json() as { data: { linked: number; suggested: number } }
  return body.data
}

async function draftAction(id: string, action: 'link' | 'reject' | 'unlink', payload?: unknown) {
  const response = await parseResponse(await fetch(`/api/published/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  }))
  const body = await response.json() as { data: unknown }
  return studioDraftRecordSchema.parse(body.data)
}

/**
 * 确认关联建议，或把草稿手动关联到一篇笔记。
 * @param id 草稿 id。
 * @param sourceItemId 笔记 id，必须在最新笔记列表中。
 * @returns 更新后的记录。
 * @throws Error 笔记不存在、已关联到其他草稿或请求失败时。
 */
export function linkTrackedDraft(id: string, sourceItemId: string) {
  return draftAction(id, 'link', { sourceItemId })
}

/**
 * 否决关联建议，之后不再为这篇草稿建议同一篇笔记。
 * @param id 草稿 id。
 * @returns 更新后的记录。
 * @throws Error 草稿没有待确认的建议或请求失败时。
 */
export function rejectTrackedDraft(id: string) {
  return draftAction(id, 'reject')
}

/**
 * 取消草稿的关联，恢复为待发布。
 * @param id 草稿 id。
 * @returns 更新后的记录。
 * @throws Error 草稿不存在或请求失败时。
 */
export function unlinkTrackedDraft(id: string) {
  return draftAction(id, 'unlink')
}

/**
 * 读取草稿箱列表（按最近更新倒序）。
 * @returns 草稿箱列表项。
 * @throws Error 请求失败或响应格式不符时。
 */
export async function fetchDraftSummaries() {
  const response = await parseResponse(await fetch('/api/drafts'))
  const body = await response.json() as { data: unknown }
  return studioDraftSummaryListSchema.parse(body.data)
}

/**
 * 读取草稿箱中某篇草稿的完整内容。
 * @param id 草稿 id。
 * @returns 草稿。
 * @throws Error 草稿不存在、没有保存内容、内容不兼容或请求失败时。
 */
export async function fetchStoredDraft(id: string) {
  const response = await parseResponse(await fetch(`/api/drafts/${encodeURIComponent(id)}`))
  const body = await response.json() as { data: unknown }
  return studioStoredDraftSchema.parse(body.data)
}

/**
 * 把草稿保存到草稿箱（新建或覆盖同 id 的草稿）。
 * @param draft 带 id 的草稿。
 * @returns 保存后的草稿箱列表项。
 * @throws Error 请求失败（带服务端错误信息）或响应格式不符时。
 */
export async function saveStoredDraft(draft: StudioStoredDraft) {
  const response = await parseResponse(await fetch(`/api/drafts/${encodeURIComponent(draft.id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ draft }),
  }))
  const body = await response.json() as { data: unknown }
  return studioDraftSummarySchema.parse(body.data)
}

/**
 * 从草稿箱删除草稿。
 * @param id 草稿 id。
 * @throws Error 草稿已关联发布笔记（需先取消关联）、不存在或请求失败时。
 */
export async function deleteStoredDraft(id: string) {
  await parseResponse(await fetch(`/api/drafts/${encodeURIComponent(id)}`, { method: 'DELETE' }))
}

/**
 * 上传一张截图作为卡片配图。
 * @param file 图片文件（PNG、JPEG、GIF 或 WebP，最大 5 MB，服务端按文件头校验）。
 * @returns 截图 id，用于 { kind: 'asset', id } 配图引用。
 * @throws Error 文件过大、格式不支持、截图存储未配置或请求失败时（带服务端错误信息）。
 */
export async function uploadStudioAsset(file: File) {
  const body = new FormData()
  body.append('file', file)
  const response = await parseResponse(await fetch('/api/studio/assets', { method: 'POST', body }))
  const payload = await response.json() as { data: { id: string } }
  return payload.data.id
}
