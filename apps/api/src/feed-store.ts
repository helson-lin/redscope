import { randomUUID } from 'node:crypto'
import type { FeedItem, FeedRun, FeedSource } from '@redscope/contracts'
import { createTopic, getAccountProfile, getLatestImport, listStudioDraftRecords, listTopics, pool } from './db.ts'
import type { FeedStore } from './feeds.ts'
import { trackDrafts } from './published.ts'
import { buildStudioAccountContext } from './studio-context.ts'
import { formatAccountProfileForPrompt, isAccountProfileEmpty } from './account-profile.ts'

const iso = (value: unknown) => value === null || value === undefined ? null : new Date(value as Date | string).toISOString()

function mapSource(row: Record<string, unknown>): FeedSource {
  return {
    id: String(row.id),
    kind: row.kind as FeedSource['kind'],
    target: String(row.target ?? ''),
    name: String(row.name),
    weight: Number(row.weight),
    enabled: Boolean(row.enabled),
    lastFetchedAt: iso(row.last_fetched_at),
    lastError: row.last_error === null || row.last_error === undefined ? null : String(row.last_error),
    lastNewCount: Number(row.last_new_count ?? 0),
    createdAt: iso(row.created_at)!,
  }
}

function mapItem(row: Record<string, unknown>): FeedItem {
  return {
    id: String(row.id),
    sourceId: row.source_id === null || row.source_id === undefined ? null : String(row.source_id),
    sourceName: String(row.source_name),
    sourceKind: row.source_kind as FeedItem['sourceKind'],
    title: String(row.title),
    url: String(row.url),
    author: String(row.author ?? ''),
    excerpt: String(row.excerpt ?? ''),
    summary: row.summary === null || row.summary === undefined ? null : String(row.summary),
    relevance: row.relevance === null || row.relevance === undefined ? null : Number(row.relevance),
    relevanceReason: row.relevance_reason === null || row.relevance_reason === undefined ? null : String(row.relevance_reason),
    tags: (row.tags ?? []) as string[],
    status: row.status as FeedItem['status'],
    topicId: row.topic_id === null || row.topic_id === undefined ? null : String(row.topic_id),
    publishedAt: iso(row.published_at),
    fetchedAt: iso(row.fetched_at)!,
  }
}

function mapRun(row: Record<string, unknown>): FeedRun {
  return {
    id: String(row.id),
    kind: row.kind as FeedRun['kind'],
    trigger: row.trigger as FeedRun['trigger'],
    status: row.status as FeedRun['status'],
    stats: (row.stats ?? {}) as Record<string, number>,
    error: row.error === null || row.error === undefined ? null : String(row.error),
    startedAt: iso(row.started_at)!,
    finishedAt: iso(row.finished_at),
  }
}

/** 选题时视为「最近已有」的选题天数。 */
export const recentTopicDays = 14

/**
 * 基于 PostgreSQL 的选题池数据访问实现。
 * insertItems 依赖 feed_items.content_hash 唯一约束去重；listCandidates 按相关度（未打分按 5）、来源权重、时间排序；updateItemStatus 不修改已被选成选题的内容（原样返回）；
 * loadPickContext 复用内容工坊的账号上下文（画像、高表现笔记、已发布草稿表现），并列出最近 recentTopicDays 天的选题标题。
 */
export const dbFeedStore: FeedStore = {
  listSources: async () => (await pool.query('SELECT * FROM feed_sources ORDER BY created_at')).rows.map(mapSource),
  createSource: async (input) => {
    const inserted = await pool.query(
      `INSERT INTO feed_sources (id, kind, target, name, weight) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (kind, target) DO NOTHING RETURNING *`,
      [randomUUID(), input.kind, input.target, input.name, input.weight],
    )
    if (inserted.rowCount) return { source: mapSource(inserted.rows[0]), created: true }
    const existing = await pool.query('SELECT * FROM feed_sources WHERE kind = $1 AND target = $2', [input.kind, input.target])
    return { source: mapSource(existing.rows[0]), created: false }
  },
  updateSource: async (id, update) => {
    const result = await pool.query(
      `UPDATE feed_sources SET name = COALESCE($2, name), weight = COALESCE($3, weight), enabled = COALESCE($4, enabled)
       WHERE id = $1 RETURNING *`,
      [id, update.name ?? null, update.weight ?? null, update.enabled ?? null],
    )
    return result.rowCount ? mapSource(result.rows[0]) : null
  },
  deleteSource: async (id) => Boolean((await pool.query('DELETE FROM feed_sources WHERE id = $1', [id])).rowCount),
  recordSourceFetch: async (id, { error, newCount }) => {
    await pool.query('UPDATE feed_sources SET last_fetched_at = NOW(), last_error = $2, last_new_count = $3 WHERE id = $1', [id, error, newCount])
  },
  insertItems: async (items) => {
    if (!items.length) return 0
    const result = await pool.query(
      `INSERT INTO feed_items (id, source_id, source_name, source_kind, content_hash, title, url, author, excerpt, published_at)
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS t(id UUID, source_id UUID, source_name TEXT, source_kind TEXT, content_hash TEXT, title TEXT, url TEXT, author TEXT, excerpt TEXT, published_at TIMESTAMPTZ)
       ON CONFLICT (content_hash) DO NOTHING`,
      [JSON.stringify(items.map((item) => ({
        id: randomUUID(), source_id: item.sourceId, source_name: item.sourceName, source_kind: item.sourceKind, content_hash: item.contentHash,
        title: item.title, url: item.url, author: item.author, excerpt: item.excerpt, published_at: item.publishedAt,
      })))],
    )
    return result.rowCount ?? 0
  },
  listItems: async ({ status, days, limit }) => {
    const result = await pool.query(
      `SELECT * FROM feed_items WHERE fetched_at >= NOW() - make_interval(days => $1) AND ($2::text IS NULL OR status = $2)
       ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT $3`,
      [days, status ?? null, limit],
    )
    return result.rows.map(mapItem)
  },
  getItem: async (id) => {
    const result = await pool.query('SELECT * FROM feed_items WHERE id = $1', [id])
    return result.rowCount ? mapItem(result.rows[0]) : null
  },
  updateItemStatus: async (id, status) => {
    const updated = await pool.query(`UPDATE feed_items SET status = $2 WHERE id = $1 AND status <> 'picked' RETURNING *`, [id, status])
    if (updated.rowCount) return mapItem(updated.rows[0])
    const current = await pool.query('SELECT * FROM feed_items WHERE id = $1', [id])
    return current.rowCount ? mapItem(current.rows[0]) : null
  },
  listUnsummarized: async (limit, needRelevance) => (await pool.query(
    `SELECT * FROM feed_items WHERE status = 'new' AND fetched_at >= NOW() - INTERVAL '3 days' AND (summary IS NULL OR ($2 AND relevance IS NULL))
     ORDER BY fetched_at DESC LIMIT $1`,
    [limit, needRelevance],
  )).rows.map(mapItem),
  saveSummaries: async (summaries) => {
    if (!summaries.length) return
    await pool.query(
      `UPDATE feed_items SET summary = t.summary, tags = t.tags, relevance = t.relevance, relevance_reason = NULLIF(t.relevance_reason, ''),
         status = CASE WHEN t.ignore AND feed_items.status = 'new' THEN 'ignored' ELSE feed_items.status END
       FROM jsonb_to_recordset($1::jsonb) AS t(id UUID, summary TEXT, tags JSONB, relevance INTEGER, relevance_reason TEXT, ignore BOOLEAN)
       WHERE feed_items.id = t.id`,
      [JSON.stringify(summaries.map((summary) => ({ id: summary.id, summary: summary.summary, tags: summary.tags, relevance: summary.relevance, relevance_reason: summary.relevanceReason, ignore: summary.ignore })))],
    )
  },
  loadAccountProfile: async () => {
    const profile = await getAccountProfile()
    return isAccountProfileEmpty(profile) ? '' : formatAccountProfileForPrompt(profile)
  },
  listCandidates: async (hours, limit) => (await pool.query(
    `SELECT i.*, COALESCE(s.weight, 3) AS weight FROM feed_items i LEFT JOIN feed_sources s ON s.id = i.source_id
     WHERE i.status = 'new' AND i.fetched_at >= NOW() - make_interval(hours => $1)
     ORDER BY COALESCE(i.relevance, 5) DESC, COALESCE(s.weight, 3) DESC, COALESCE(i.published_at, i.fetched_at) DESC LIMIT $2`,
    [hours, limit],
  )).rows.map((row) => ({ ...mapItem(row), weight: Number(row.weight) })),
  markPicked: async (itemIds, topicId) => {
    await pool.query(`UPDATE feed_items SET status = 'picked', topic_id = $2 WHERE id = ANY($1::uuid[])`, [itemIds, topicId])
  },
  startRun: async (kind, trigger) => mapRun((await pool.query(
    'INSERT INTO feed_runs (id, kind, trigger) VALUES ($1, $2, $3) RETURNING *', [randomUUID(), kind, trigger],
  )).rows[0]),
  finishRun: async (id, { status, stats, error }) => {
    await pool.query('UPDATE feed_runs SET status = $2, stats = $3::jsonb, error = $4, finished_at = NOW() WHERE id = $1', [id, status, JSON.stringify(stats), error])
  },
  lastRun: async (kind) => {
    const result = await pool.query('SELECT * FROM feed_runs WHERE kind = $1 ORDER BY started_at DESC LIMIT 1', [kind])
    return result.rowCount ? mapRun(result.rows[0]) : null
  },
  failInterruptedRuns: async () => {
    await pool.query(`UPDATE feed_runs SET status = 'failed', error = '服务重启，任务中断', finished_at = NOW() WHERE status = 'running'`)
  },
  loadPickContext: async () => {
    const [profile, notes, records, topics] = await Promise.all([getAccountProfile(), getLatestImport('xiaohongshu-note-list'), listStudioDraftRecords(), listTopics()])
    const items = notes?.contentItems ?? []
    const now = new Date()
    const cutoff = now.getTime() - recentTopicDays * 86_400_000
    return {
      accountContext: buildStudioAccountContext(profile, items, now, trackDrafts(records.filter((record) => record.status === 'linked'), items, now)),
      recentTopics: topics.filter((topic) => Date.parse(topic.createdAt) >= cutoff).map((topic) => topic.title).slice(0, 60),
      pillars: profile.contentPillars,
    }
  },
  createTopic,
}
