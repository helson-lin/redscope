import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { Pool, type PoolClient } from 'pg'
import { buildContentItemId, contentGrowthWindows } from '@redscope/contracts'
import { mergeAccountImports } from './account-imports.ts'
import { buildContentItemGrowth, type GrowthSnapshot } from './content-growth.ts'
import type { AccountProfile, AccountProfileUpdate, StudioDraftSummary, StudioStoredDraft, DraftLinkMethod, DraftLinkStatus, StudioDraftRecord, StudioDraftRecordInput, Topic, TopicCreate, TopicStatus, TopicUpdate, AppSettings, AppSettingsUpdate, ContentItem, ContentItemGrowth, ContentItemSnapshot, ContentItemUpdate, ImportSummary, MetricKey, NoteDetailSeriesMetricKey, NoteDetailSummary, StoredFile, XhsImportResult, XhsSyncFileResult, XhsSyncRun } from '@redscope/contracts'

const connectionString = process.env.DATABASE_URL ?? 'postgres://redscope:redscope@localhost:5432/redscope'

export const pool = new Pool({ connectionString, max: 10 })

/** Apply idempotent schema migrations; takes no parameters, returns void, and throws on file or SQL errors. */
export async function migrate() {
  for (const name of ['001_init.sql', '002_object_storage.sql', '003_content_items.sql', '004_content_item_editing.sql', '005_content_items_source_item_id_index.sql', '006_content_items_tags.sql', '007_content_item_tags_table.sql', '008_content_items_agent_error.sql', '009_content_item_profiles.sql', '010_note_detail.sql', '011_xhs_sync.sql', '012_account_overview_metrics.sql', '013_app_settings.sql', '014_app_settings_theme.sql', '015_account_publish_metrics.sql', '016_account_profile.sql', '017_topics.sql', '018_studio_drafts.sql', '019_studio_draft_content.sql', '020_feeds.sql', '021_feed_item_relevance.sql']) {
    const migrationUrl = new URL(`../migrations/${name}`, import.meta.url)
    const sql = await readFile(fileURLToPath(migrationUrl), 'utf8')
    await pool.query(sql)
  }
}

async function transaction<T>(callback: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await callback(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export type ImportOrigin = 'manual' | 'xhs-sync'

/**
 * Persist or replace a normalized import and its metrics in one transaction.
 * @param data Parsed report, including optional stored-file metadata.
 * @param meta Import origin and content hash for deduplication.
 * @returns Resolves after commit; database errors throw and roll back all writes.
 */
export async function saveImport(data: XhsImportResult, meta: { origin: ImportOrigin; contentSha256: string }) {
  await transaction(async (client) => {
    await client.query(
      `INSERT INTO imports (id, file_name, file_size, source, imported_at, date_start, date_end, total_rows, sheet_count, warnings, object_bucket, object_key, object_etag, file_sha256, content_type, origin, content_sha256)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (id) DO UPDATE SET
         file_name = EXCLUDED.file_name,
         file_size = EXCLUDED.file_size,
         source = EXCLUDED.source,
         imported_at = EXCLUDED.imported_at,
         date_start = EXCLUDED.date_start,
         date_end = EXCLUDED.date_end,
         total_rows = EXCLUDED.total_rows,
         sheet_count = EXCLUDED.sheet_count,
         warnings = EXCLUDED.warnings,
         object_bucket = EXCLUDED.object_bucket,
         object_key = EXCLUDED.object_key,
         object_etag = EXCLUDED.object_etag,
         file_sha256 = EXCLUDED.file_sha256,
         content_type = EXCLUDED.content_type,
         origin = EXCLUDED.origin,
         content_sha256 = EXCLUDED.content_sha256`,
      [data.id, data.fileName, data.fileSize, data.source, data.importedAt, data.dateRange?.start ?? null, data.dateRange?.end ?? null, data.totalRows, data.sheets.length, JSON.stringify(data.warnings), data.storedFile?.bucket ?? null, data.storedFile?.key ?? null, data.storedFile?.etag ?? null, data.storedFile?.sha256 ?? null, data.storedFile?.contentType ?? null, meta.origin, meta.contentSha256],
    )

    await client.query('DELETE FROM import_metrics WHERE import_id = $1', [data.id])
    await client.query(
      `INSERT INTO import_metrics (
         import_id, impressions, views, cover_click_rate, average_watch_seconds, total_watch_seconds, completion_rate,
         likes, comments, favorites, shares, net_followers, new_followers, unfollows, profile_visitors, total_posts, video_posts, image_posts
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [data.id, data.metrics.impressions ?? null, data.metrics.views ?? null, data.metrics.coverClickRate ?? null, data.metrics.averageWatchSeconds ?? null, data.metrics.totalWatchSeconds ?? null, data.metrics.completionRate ?? null, data.metrics.likes ?? null, data.metrics.comments ?? null, data.metrics.favorites ?? null, data.metrics.shares ?? null, data.metrics.netFollowers ?? null, data.metrics.newFollowers ?? null, data.metrics.unfollows ?? null, data.metrics.profileVisitors ?? null, data.metrics.totalPosts ?? null, data.metrics.videoPosts ?? null, data.metrics.imagePosts ?? null],
    )

    await client.query('DELETE FROM import_trend_points WHERE import_id = $1', [data.id])
    for (const [metric, points] of Object.entries(data.trends) as Array<[MetricKey, NonNullable<XhsImportResult['trends'][MetricKey]>]>) {
      for (const point of points ?? []) {
        await client.query(
          `INSERT INTO import_trend_points (import_id, metric, occurred_on, value, raw_value) VALUES ($1,$2,$3,$4,$5)`,
          [data.id, metric, point.date, point.value, String(point.rawValue)],
        )
      }
    }

    await client.query('DELETE FROM imported_sheets WHERE import_id = $1', [data.id])
    for (const [position, sheet] of data.sheets.entries()) {
      await client.query(
        `INSERT INTO imported_sheets (import_id, position, name, recognized_as, headers, rows, valid_rows, issue_rows)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8)`,
        [data.id, position, sheet.name, sheet.recognizedAs, JSON.stringify(sheet.headers), JSON.stringify(sheet.rows), sheet.validRows, sheet.issueRows],
      )
    }

    await client.query('DELETE FROM content_items WHERE import_id = $1', [data.id])
    for (const [position, item] of data.contentItems.entries()) {
      await client.query(
        `INSERT INTO content_items (
          import_id, position, source_item_id, title, published_at, content_type,
          impressions, views, cover_click_rate, likes, comments, favorites,
          followers_gained, shares, average_watch_seconds, danmaku
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [data.id, position, item.id, item.title, item.publishedAt, item.contentType, item.impressions, item.views, item.coverClickRate, item.likes, item.comments, item.favorites, item.followersGained, item.shares, item.averageWatchSeconds, item.danmaku],
      )
    }

    await client.query('DELETE FROM note_detail_metrics WHERE import_id = $1', [data.id])
    await client.query('DELETE FROM note_detail_series_points WHERE import_id = $1', [data.id])
    if (data.noteDetail) {
      const m = data.noteDetail.metrics
      await client.query(
        `INSERT INTO note_detail_metrics (
          import_id, source_item_id, impressions, views, cover_click_rate, average_watch_seconds,
          completion_rate, exit_rate_2s, followers_gained, impressions_fan_share, views_fan_share,
          cover_click_rate_fan_share, average_watch_seconds_fan_share, completion_rate_fan_share, exit_rate_2s_fan_share
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          data.id, data.noteDetail.sourceItemId,
          m.impressions ?? null, m.views ?? null, m.coverClickRate ?? null, m.averageWatchSeconds ?? null,
          m.completionRate ?? null, m.exitRate2s ?? null, m.followersGained ?? null, m.impressionsFanShare ?? null,
          m.viewsFanShare ?? null, m.coverClickRateFanShare ?? null, m.averageWatchSecondsFanShare ?? null,
          m.completionRateFanShare ?? null, m.exitRate2sFanShare ?? null,
        ],
      )
      for (const point of data.noteDetail.series) {
        await client.query(
          `INSERT INTO note_detail_series_points (import_id, source_item_id, metric, granularity, occurred_at, value, raw_value)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [data.id, data.noteDetail.sourceItemId, point.metric, point.granularity, point.occurredAt, point.value, String(point.rawValue)],
        )
      }
    }
  })
}

// 老数据用「首次发布时间 + 行序」造 ID，行序会随排序或新笔记漂移，这里用标题回填成稳定 ID。
export async function backfillContentItemIds() {
  const result = await pool.query('SELECT id, source_item_id, title, published_at FROM content_items')
  let updated = 0
  for (const row of result.rows) {
    const publishedAt = new Date(row.published_at as Date | string).toISOString()
    const nextId = await buildContentItemId(publishedAt, String(row.title))
    if (nextId === row.source_item_id) continue
    await pool.query('UPDATE content_items SET source_item_id = $2 WHERE id = $1', [row.id, nextId])
    updated += 1
  }
  return updated
}

export async function getContentItemTimeline(itemId: string): Promise<ContentItemSnapshot[]> {
  const result = await pool.query(
    `SELECT ci.import_id, i.imported_at, ci.impressions, ci.views, ci.cover_click_rate,
            ci.likes, ci.comments, ci.favorites, ci.shares, ci.followers_gained, ci.average_watch_seconds
     FROM content_items ci
     JOIN imports i ON i.id = ci.import_id
     WHERE ci.source_item_id = $1
     ORDER BY i.imported_at ASC`,
    [itemId],
  )
  return result.rows.map((row) => ({
    importId: String(row.import_id),
    importedAt: new Date(row.imported_at as Date | string).toISOString(),
    impressions: Number(row.impressions),
    views: Number(row.views),
    coverClickRate: Number(row.cover_click_rate),
    likes: Number(row.likes),
    comments: Number(row.comments),
    favorites: Number(row.favorites),
    shares: Number(row.shares),
    followersGained: Number(row.followers_gained),
    averageWatchSeconds: Number(row.average_watch_seconds),
  }))
}

// 只取落在各窗口边界 ±3 天内、且不晚于当前导入的快照，避免把整段每小时同步历史都拉出来；
// 发布时间以当前导入的行为准（不同批次导出的秒数可能不同）。
export async function getImportContentGrowth(importId: string): Promise<ContentItemGrowth[] | null> {
  const reference = await pool.query('SELECT imported_at FROM imports WHERE id = $1', [importId])
  if (!reference.rowCount) return null
  const referenceAt = new Date(reference.rows[0].imported_at as Date | string)

  const [items, snapshots] = await Promise.all([
    pool.query('SELECT source_item_id, published_at FROM content_items WHERE import_id = $1 ORDER BY position ASC', [importId]),
    pool.query(
      `SELECT cur.source_item_id, i.imported_at, ci.impressions, ci.views, ci.cover_click_rate,
              ci.likes, ci.comments, ci.favorites, ci.shares, ci.followers_gained
       FROM content_items cur
       JOIN content_items ci ON ci.source_item_id = cur.source_item_id
       JOIN imports i ON i.id = ci.import_id
       WHERE cur.import_id = $1
         AND i.imported_at <= $2
         AND EXISTS (
           SELECT 1 FROM unnest($3::int[]) AS w(days)
           WHERE i.imported_at BETWEEN cur.published_at + make_interval(days => w.days) - INTERVAL '3 days'
                                   AND cur.published_at + make_interval(days => w.days) + INTERVAL '3 days'
         )`,
      [importId, referenceAt, [...contentGrowthWindows]],
    ),
  ])

  const byItem = new Map<string, GrowthSnapshot[]>()
  for (const row of snapshots.rows) {
    const id = String(row.source_item_id)
    const list = byItem.get(id) ?? []
    list.push({
      importedAt: new Date(row.imported_at as Date | string),
      impressions: Number(row.impressions),
      views: Number(row.views),
      coverClickRate: Number(row.cover_click_rate),
      likes: Number(row.likes),
      comments: Number(row.comments),
      favorites: Number(row.favorites),
      shares: Number(row.shares),
      followersGained: Number(row.followers_gained),
    })
    byItem.set(id, list)
  }

  return items.rows.map((row) => buildContentItemGrowth(
    String(row.source_item_id),
    new Date(row.published_at as Date | string),
    byItem.get(String(row.source_item_id)) ?? [],
    referenceAt,
  ))
}

// 一篇笔记可能被多次导入单篇明细（每次都是新的快照），取 imports.imported_at 最新的一条。
export async function getLatestNoteDetail(sourceItemId: string): Promise<NoteDetailSummary | null> {
  const result = await pool.query(
    `SELECT ndm.*, i.imported_at
     FROM note_detail_metrics ndm
     JOIN imports i ON i.id = ndm.import_id
     WHERE ndm.source_item_id = $1
     ORDER BY i.imported_at DESC LIMIT 1`,
    [sourceItemId],
  )
  if (!result.rowCount) return null
  const row = result.rows[0]
  const metrics: NoteDetailSummary['metrics'] = {}
  const assign = (key: keyof NoteDetailSummary['metrics'], column: string) => {
    if (row[column] !== null) metrics[key] = Number(row[column])
  }
  assign('impressions', 'impressions')
  assign('views', 'views')
  assign('coverClickRate', 'cover_click_rate')
  assign('averageWatchSeconds', 'average_watch_seconds')
  assign('completionRate', 'completion_rate')
  assign('exitRate2s', 'exit_rate_2s')
  assign('followersGained', 'followers_gained')
  assign('impressionsFanShare', 'impressions_fan_share')
  assign('viewsFanShare', 'views_fan_share')
  assign('coverClickRateFanShare', 'cover_click_rate_fan_share')
  assign('averageWatchSecondsFanShare', 'average_watch_seconds_fan_share')
  assign('completionRateFanShare', 'completion_rate_fan_share')
  assign('exitRate2sFanShare', 'exit_rate_2s_fan_share')

  return {
    importId: String(row.import_id),
    importedAt: new Date(row.imported_at as Date | string).toISOString(),
    metrics,
  }
}

function isoDate(value: Date | string | null) {
  if (!value) return null
  if (value instanceof Date) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  return String(value).slice(0, 10)
}

function mapContentItem(item: Record<string, unknown>): ContentItem {
  const cover = item.cover_key ? {
    bucket: String(item.cover_bucket),
    key: String(item.cover_key),
    etag: item.cover_etag === null ? null : String(item.cover_etag),
    sha256: String(item.cover_sha256),
    contentType: String(item.cover_content_type),
  } : null

  return {
    id: String(item.source_item_id),
    title: String(item.title),
    publishedAt: new Date(item.published_at as Date | string).toISOString(),
    contentType: String(item.content_type),
    impressions: Number(item.impressions),
    views: Number(item.views),
    coverClickRate: Number(item.cover_click_rate),
    likes: Number(item.likes),
    comments: Number(item.comments),
    favorites: Number(item.favorites),
    followersGained: Number(item.followers_gained),
    shares: Number(item.shares),
    averageWatchSeconds: Number(item.average_watch_seconds),
    danmaku: Number(item.danmaku),
    cover,
    agentStatus: (item.agent_status ?? 'not-analyzed') as ContentItem['agentStatus'],
    agentAnalysis: (item.agent_analysis ?? null) as ContentItem['agentAnalysis'],
    topicSuggestions: (item.topic_suggestions ?? []) as ContentItem['topicSuggestions'],
    analyzedAt: item.analyzed_at ? new Date(item.analyzed_at as Date | string).toISOString() : null,
    tags: (item.tags ?? []) as ContentItem['tags'],
    agentError: item.agent_error === null || item.agent_error === undefined ? null : String(item.agent_error),
  }
}

// tags / 封面 / AI 诊断结果都是笔记（source_item_id）本身的属性，不随导入变化，
// 统一存在 content_item_profiles 里，这样同一篇笔记跨多次导入共享同一份数据，
// 不会被新导入生成的默认值行冲掉。content_items 只保留「这次导入测量到的数字」。
async function ensureContentItemProfile(client: Pick<PoolClient, 'query'>, sourceItemId: string) {
  await client.query(
    `INSERT INTO content_item_profiles (source_item_id) VALUES ($1) ON CONFLICT (source_item_id) DO NOTHING`,
    [sourceItemId],
  )
}

async function upsertContentItemTags(client: Pick<PoolClient, 'query'>, sourceItemId: string, tags: ContentItem['tags']) {
  await ensureContentItemProfile(client, sourceItemId)
  await client.query(
    `UPDATE content_item_profiles SET tags = $2::jsonb, updated_at = NOW() WHERE source_item_id = $1`,
    [sourceItemId, JSON.stringify(tags)],
  )
}

const contentItemSelect = `
  SELECT ci.*,
    COALESCE(cip.tags, '[]'::jsonb) AS tags,
    cip.cover_bucket, cip.cover_key, cip.cover_etag, cip.cover_sha256, cip.cover_content_type,
    COALESCE(cip.agent_status, 'not-analyzed') AS agent_status,
    cip.agent_analysis, COALESCE(cip.topic_suggestions, '[]'::jsonb) AS topic_suggestions,
    cip.agent_error, cip.analyzed_at, cip.analyzed_import_id
  FROM content_items ci
  LEFT JOIN content_item_profiles cip USING (source_item_id)
`

export async function getImportContentItems(importId: string): Promise<ContentItem[]> {
  const result = await pool.query(`${contentItemSelect} WHERE ci.import_id = $1 ORDER BY ci.position ASC`, [importId])
  return result.rows.map(mapContentItem)
}

export async function getContentItem(importId: string, itemId: string, client: Pick<PoolClient, 'query'> = pool): Promise<ContentItem | null> {
  const result = await client.query(
    `${contentItemSelect} WHERE ci.import_id = $1 AND ci.source_item_id = $2 LIMIT 1`,
    [importId, itemId],
  )
  return result.rowCount ? mapContentItem(result.rows[0]) : null
}

export async function updateContentItem(importId: string, itemId: string, update: ContentItemUpdate, cover?: StoredFile): Promise<ContentItem | null> {
  return transaction(async (client) => {
    const result = await client.query(
      `UPDATE content_items SET
        title = $3, published_at = $4, content_type = $5,
        impressions = $6, views = $7, cover_click_rate = $8,
        likes = $9, comments = $10, favorites = $11,
        followers_gained = $12, shares = $13, average_watch_seconds = $14, danmaku = $15,
        updated_at = NOW()
       WHERE import_id = $1 AND source_item_id = $2
       RETURNING *`,
      [importId, itemId, update.title, update.publishedAt, update.contentType, update.impressions, update.views, update.coverClickRate, update.likes, update.comments, update.favorites, update.followersGained, update.shares, update.averageWatchSeconds, update.danmaku],
    )
    if (!result.rowCount) return null

    await ensureContentItemProfile(client, itemId)
    await client.query(
      `UPDATE content_item_profiles SET
        tags = $2::jsonb,
        cover_bucket = COALESCE($3, cover_bucket),
        cover_key = COALESCE($4, cover_key),
        cover_etag = CASE WHEN $4::text IS NULL THEN cover_etag ELSE $5 END,
        cover_sha256 = COALESCE($6, cover_sha256),
        cover_content_type = COALESCE($7, cover_content_type),
        updated_at = NOW()
       WHERE source_item_id = $1`,
      [itemId, JSON.stringify(update.tags), cover?.bucket ?? null, cover?.key ?? null, cover?.etag ?? null, cover?.sha256 ?? null, cover?.contentType ?? null],
    )

    return getContentItem(importId, itemId, client)
  })
}

export async function setContentItemAnalysisQueued(importId: string, itemId: string): Promise<ContentItem | null> {
  return transaction(async (client) => {
    await ensureContentItemProfile(client, itemId)
    await client.query(
      `UPDATE content_item_profiles SET agent_status = 'queued', updated_at = NOW() WHERE source_item_id = $1`,
      [itemId],
    )
    return getContentItem(importId, itemId, client)
  })
}

export async function saveContentItemAnalysis(importId: string, itemId: string, analysis: {
  agentAnalysis: ContentItem['agentAnalysis']
  topicSuggestions: ContentItem['topicSuggestions']
  tags: ContentItem['tags']
}) {
  await transaction(async (client) => {
    await ensureContentItemProfile(client, itemId)
    await client.query(
      `UPDATE content_item_profiles SET
        agent_status = 'completed',
        agent_analysis = $2::jsonb,
        topic_suggestions = $3::jsonb,
        agent_error = NULL,
        analyzed_at = NOW(),
        analyzed_import_id = $4,
        tags = $5::jsonb,
        updated_at = NOW()
       WHERE source_item_id = $1`,
      [itemId, JSON.stringify(analysis.agentAnalysis), JSON.stringify(analysis.topicSuggestions), importId, JSON.stringify(analysis.tags)],
    )
  })
}

export async function markContentItemAnalysisFailed(importId: string, itemId: string, message: string) {
  await ensureContentItemProfile(pool, itemId)
  await pool.query(
    `UPDATE content_item_profiles SET agent_status = 'failed', agent_error = $2, updated_at = NOW() WHERE source_item_id = $1`,
    [itemId, message],
  )
}

/**
 * Read the latest import, combining complementary account reports for its date range.
 * @param source Optional report source; omitted reads the latest individual import.
 * @returns Latest normalized snapshot, or null when no matching import exists.
 * @throws Database errors; performs read-only queries.
 */
export async function getLatestImport(source?: XhsImportResult['source']): Promise<XhsImportResult | null> {
  const importResult = source
    ? await pool.query('SELECT * FROM imports WHERE source = $1 ORDER BY imported_at DESC LIMIT 1', [source])
    : await pool.query('SELECT * FROM imports ORDER BY imported_at DESC LIMIT 1')
  if (!importResult.rowCount) return null
  const record = importResult.rows[0]
  if (source === 'xiaohongshu-30-day') {
    const reports = await pool.query(
      `SELECT DISTINCT ON (s.name) i.* FROM imports i
       JOIN imported_sheets s ON s.import_id = i.id
       WHERE i.source = $1 AND i.date_start IS NOT DISTINCT FROM $2::date
         AND i.date_end IS NOT DISTINCT FROM $3::date
         AND s.name IN ('账号总体观看数据', '账号总体互动数据', '账号总体涨粉数据', '账号总体发布数据')
       ORDER BY s.name, i.imported_at DESC, i.id DESC`,
      [source, record.date_start, record.date_end],
    )
    return mergeAccountImports(await Promise.all((reports.rowCount ? reports.rows : [record]).map(loadImportRecord)))
  }
  return loadImportRecord(record)
}

async function loadImportRecord(record: Record<string, any>): Promise<XhsImportResult> {
  const [metricsResult, trendsResult, sheetsResult, contentItemsResult, noteDetailMetricsResult, noteDetailSeriesResult] = await Promise.all([
    pool.query('SELECT * FROM import_metrics WHERE import_id = $1', [record.id]),
    pool.query('SELECT metric, occurred_on, value, raw_value FROM import_trend_points WHERE import_id = $1 ORDER BY occurred_on ASC', [record.id]),
    pool.query('SELECT * FROM imported_sheets WHERE import_id = $1 ORDER BY position ASC', [record.id]),
    pool.query(`${contentItemSelect} WHERE ci.import_id = $1 ORDER BY ci.position ASC`, [record.id]),
    pool.query('SELECT * FROM note_detail_metrics WHERE import_id = $1', [record.id]),
    pool.query('SELECT metric, granularity, occurred_at, value, raw_value FROM note_detail_series_points WHERE import_id = $1 ORDER BY occurred_at ASC', [record.id]),
  ])

  const metricRow = metricsResult.rows[0] ?? {}
  const trends: XhsImportResult['trends'] = {}
  for (const point of trendsResult.rows) {
    const key = point.metric as MetricKey
    const target = trends[key] ?? []
    target.push({ date: isoDate(point.occurred_on)!, value: Number(point.value), rawValue: point.raw_value })
    trends[key] = target
  }

  const metrics: XhsImportResult['metrics'] = {}
  if (metricRow.impressions != null) metrics.impressions = Number(metricRow.impressions)
  if (metricRow.views != null) metrics.views = Number(metricRow.views)
  if (metricRow.cover_click_rate != null) metrics.coverClickRate = Number(metricRow.cover_click_rate)
  if (metricRow.average_watch_seconds != null) metrics.averageWatchSeconds = Number(metricRow.average_watch_seconds)
  if (metricRow.total_watch_seconds != null) metrics.totalWatchSeconds = Number(metricRow.total_watch_seconds)
  if (metricRow.completion_rate != null) metrics.completionRate = Number(metricRow.completion_rate)
  if (metricRow.likes != null) metrics.likes = Number(metricRow.likes)
  if (metricRow.comments != null) metrics.comments = Number(metricRow.comments)
  if (metricRow.favorites != null) metrics.favorites = Number(metricRow.favorites)
  if (metricRow.shares != null) metrics.shares = Number(metricRow.shares)
  if (metricRow.net_followers != null) metrics.netFollowers = Number(metricRow.net_followers)
  if (metricRow.new_followers != null) metrics.newFollowers = Number(metricRow.new_followers)
  if (metricRow.unfollows != null) metrics.unfollows = Number(metricRow.unfollows)
  if (metricRow.profile_visitors != null) metrics.profileVisitors = Number(metricRow.profile_visitors)
  if (metricRow.total_posts != null) metrics.totalPosts = Number(metricRow.total_posts)
  if (metricRow.video_posts != null) metrics.videoPosts = Number(metricRow.video_posts)
  if (metricRow.image_posts != null) metrics.imagePosts = Number(metricRow.image_posts)

  const storedFile = record.object_key ? {
    bucket: record.object_bucket,
    key: record.object_key,
    etag: record.object_etag,
    sha256: record.file_sha256,
    contentType: record.content_type,
  } : undefined

  const noteDetailRow = noteDetailMetricsResult.rows[0]
  let noteDetail: XhsImportResult['noteDetail']
  if (noteDetailRow) {
    const metrics: NonNullable<XhsImportResult['noteDetail']>['metrics'] = {}
    const assignNoteDetail = (key: keyof NonNullable<XhsImportResult['noteDetail']>['metrics'], column: string) => {
      if (noteDetailRow[column] !== null) metrics[key] = Number(noteDetailRow[column])
    }
    assignNoteDetail('impressions', 'impressions')
    assignNoteDetail('views', 'views')
    assignNoteDetail('coverClickRate', 'cover_click_rate')
    assignNoteDetail('averageWatchSeconds', 'average_watch_seconds')
    assignNoteDetail('completionRate', 'completion_rate')
    assignNoteDetail('exitRate2s', 'exit_rate_2s')
    assignNoteDetail('followersGained', 'followers_gained')
    assignNoteDetail('impressionsFanShare', 'impressions_fan_share')
    assignNoteDetail('viewsFanShare', 'views_fan_share')
    assignNoteDetail('coverClickRateFanShare', 'cover_click_rate_fan_share')
    assignNoteDetail('averageWatchSecondsFanShare', 'average_watch_seconds_fan_share')
    assignNoteDetail('completionRateFanShare', 'completion_rate_fan_share')
    assignNoteDetail('exitRate2sFanShare', 'exit_rate_2s_fan_share')

    noteDetail = {
      sourceItemId: noteDetailRow.source_item_id,
      metrics,
      series: noteDetailSeriesResult.rows.map((point) => ({
        metric: point.metric as NoteDetailSeriesMetricKey,
        granularity: point.granularity as 'day' | 'hour',
        occurredAt: new Date(point.occurred_at).toISOString(),
        value: Number(point.value),
        rawValue: point.raw_value,
      })),
    }
  }

  return {
    id: record.id,
    fileName: record.file_name,
    fileSize: Number(record.file_size),
    importedAt: new Date(record.imported_at).toISOString(),
    source: record.source,
    sheets: sheetsResult.rows.map((sheet) => ({
      name: sheet.name,
      headers: sheet.headers,
      rows: sheet.rows,
      recognizedAs: sheet.recognized_as,
      validRows: Number(sheet.valid_rows),
      issueRows: Number(sheet.issue_rows),
    })),
    metrics,
    trends,
    totalRows: Number(record.total_rows),
    dateRange: record.date_start && record.date_end ? { start: isoDate(record.date_start)!, end: isoDate(record.date_end)! } : null,
    warnings: record.warnings,
    contentItems: contentItemsResult.rows.map(mapContentItem),
    storedFile,
    noteDetail,
  }
}

export async function listImports(): Promise<ImportSummary[]> {
  const result = await pool.query(
    `SELECT id, file_name, file_size, source, imported_at, date_start, date_end, total_rows, sheet_count, warnings,
            object_key IS NOT NULL AS file_archived
     FROM imports ORDER BY imported_at DESC LIMIT 100`,
  )
  return result.rows.map((row) => ({
    id: String(row.id),
    fileName: row.file_name,
    fileSize: Number(row.file_size),
    source: row.source,
    importedAt: new Date(row.imported_at).toISOString(),
    dateRange: row.date_start && row.date_end ? { start: isoDate(row.date_start)!, end: isoDate(row.date_end)! } : null,
    totalRows: Number(row.total_rows),
    sheetCount: Number(row.sheet_count),
    warnings: row.warnings,
    fileArchived: row.file_archived,
  }))
}

// 单篇导出时 worker 要在创作者中心里找到这篇笔记，只能靠标题和发布时间定位（笔记没有平台原始 ID）。
export async function getLatestContentItemRef(sourceItemId: string) {
  const result = await pool.query(
    `SELECT ci.title, ci.published_at
     FROM content_items ci
     JOIN imports i ON i.id = ci.import_id
     WHERE ci.source_item_id = $1
     ORDER BY i.imported_at DESC
     LIMIT 1`,
    [sourceItemId],
  )
  const row = result.rows[0]
  return row ? { title: String(row.title), publishedAt: new Date(row.published_at).toISOString() } : null
}

// 只和同来源「最近一次」导入比较：数字回落到更早的值也是一次真实变化，应当入库。
export async function getLatestContentSha256(source: XhsImportResult['source'], noteSourceItemId: string | null) {
  const result = await pool.query(
    `SELECT i.content_sha256
     FROM imports i
     LEFT JOIN note_detail_metrics n ON n.import_id = i.id
     WHERE i.source = $1 AND ($2::text IS NULL OR n.source_item_id = $2)
     ORDER BY i.imported_at DESC
     LIMIT 1`,
    [source, noteSourceItemId],
  )
  return (result.rows[0]?.content_sha256 as string | null | undefined) ?? null
}

export type XhsConnectionRecord = {
  status: 'active' | 'needs_login' | 'needs_attention'
  nickname: string | null
  sessionCiphertext: Buffer | null
  statusReason: string | null
  connectedAt: string | null
}

export async function getXhsConnection(): Promise<XhsConnectionRecord | null> {
  const result = await pool.query('SELECT status, nickname, session_ciphertext, status_reason, connected_at FROM xhs_connection WHERE id = 1')
  const row = result.rows[0]
  if (!row) return null
  return {
    status: row.status,
    nickname: row.nickname,
    sessionCiphertext: row.session_ciphertext,
    statusReason: row.status_reason,
    connectedAt: row.connected_at ? new Date(row.connected_at).toISOString() : null,
  }
}

export async function saveXhsSession(input: { nickname: string | null; sessionCiphertext: Buffer; isNewLogin: boolean }) {
  await pool.query(
    `INSERT INTO xhs_connection (id, status, nickname, session_ciphertext, status_reason, connected_at, updated_at)
     VALUES (1, 'active', $1, $2, NULL, NOW(), NOW())
     ON CONFLICT (id) DO UPDATE SET
       status = 'active',
       nickname = COALESCE(EXCLUDED.nickname, xhs_connection.nickname),
       session_ciphertext = EXCLUDED.session_ciphertext,
       status_reason = NULL,
       connected_at = CASE WHEN $3 THEN NOW() ELSE xhs_connection.connected_at END,
       updated_at = NOW()`,
    [input.nickname, input.sessionCiphertext, input.isNewLogin],
  )
}

export async function setXhsConnectionStatus(status: 'needs_login' | 'needs_attention', reason: string) {
  await pool.query('UPDATE xhs_connection SET status = $1, status_reason = $2, updated_at = NOW() WHERE id = 1', [status, reason])
}

export async function deleteXhsConnection() {
  await pool.query('DELETE FROM xhs_connection WHERE id = 1')
}

export async function startXhsSyncRun(trigger: XhsSyncRun['trigger']) {
  const result = await pool.query(`INSERT INTO xhs_sync_runs (trigger, status) VALUES ($1, 'running') RETURNING id`, [trigger])
  return String(result.rows[0].id)
}

export async function finishXhsSyncRun(id: string, input: { status: Exclude<XhsSyncRun['status'], 'running'>; files: XhsSyncFileResult[]; error: string | null }) {
  await pool.query(
    `UPDATE xhs_sync_runs SET status = $2, files = $3::jsonb, error = $4, finished_at = NOW() WHERE id = $1`,
    [id, input.status, JSON.stringify(input.files), input.error],
  )
}

// 进程在同步中途退出会留下 running 记录，启动时收尾，避免界面一直显示「同步中」。
export async function failInterruptedXhsSyncRuns() {
  await pool.query(`UPDATE xhs_sync_runs SET status = 'failed', error = '服务重启，同步被中断', finished_at = NOW() WHERE status = 'running'`)
}

export async function listXhsSyncRuns(limit: number): Promise<XhsSyncRun[]> {
  const result = await pool.query(
    'SELECT id, trigger, status, files, error, started_at, finished_at FROM xhs_sync_runs ORDER BY started_at DESC LIMIT $1',
    [limit],
  )
  return result.rows.map((row) => ({
    id: String(row.id),
    trigger: row.trigger,
    status: row.status,
    files: row.files,
    error: row.error,
    startedAt: new Date(row.started_at).toISOString(),
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
  }))
}

function mapAppSettings(row: Record<string, unknown>): AppSettings {
  return {
    theme: (row.theme ?? 'redscope') as AppSettings['theme'],
    fontScale: row.font_scale as AppSettings['fontScale'],
    webhookEnabled: Boolean(row.webhook_enabled),
    webhookType: row.webhook_type as AppSettings['webhookType'],
    webhookUrl: row.webhook_url === null ? null : String(row.webhook_url),
    fluctuationThresholdPercent: Number(row.fluctuation_threshold_percent),
    updatedAt: new Date(row.updated_at as Date | string).toISOString(),
  }
}

export async function getAppSettings(): Promise<AppSettings> {
  const result = await pool.query('SELECT * FROM app_settings WHERE id = 1')
  // 迁移已经插入过 id=1 这一行，这里兜底一次，避免历史数据库还没跑过迁移时读空
  if (!result.rowCount) {
    await pool.query('INSERT INTO app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING')
    return getAppSettings()
  }
  return mapAppSettings(result.rows[0])
}

export async function updateAppSettings(update: AppSettingsUpdate): Promise<AppSettings> {
  const current = await getAppSettings()
  const next = { ...current, ...update }
  const result = await pool.query(
    `UPDATE app_settings SET
       theme = $1,
       font_scale = $2,
       webhook_enabled = $3,
       webhook_type = $4,
       webhook_url = $5,
       fluctuation_threshold_percent = $6,
       updated_at = NOW()
     WHERE id = 1
     RETURNING *`,
    [next.theme, next.fontScale, next.webhookEnabled, next.webhookType, next.webhookUrl, next.fluctuationThresholdPercent],
  )
  return mapAppSettings(result.rows[0])
}

function mapAccountProfile(row: Record<string, unknown>): AccountProfile {
  return {
    positioning: String(row.positioning ?? ''),
    audience: String(row.audience ?? ''),
    goal: (row.goal ?? null) as AccountProfile['goal'],
    stage: String(row.stage ?? ''),
    contentPillars: (row.content_pillars ?? []) as string[],
    persona: String(row.persona ?? ''),
    avoid: String(row.avoid ?? ''),
    benchmarkAccounts: String(row.benchmark_accounts ?? ''),
    updatedAt: row.updated_at ? new Date(row.updated_at as Date | string).toISOString() : null,
  }
}

/**
 * 读取账号画像（单例）。
 * @returns 账号画像；尚未填写时返回各字段为空的默认画像（updatedAt 为 null）。
 * @throws 数据库查询失败时抛出原始错误。
 */
export async function getAccountProfile(): Promise<AccountProfile> {
  const result = await pool.query('SELECT * FROM account_profile WHERE id = 1')
  return mapAccountProfile(result.rows[0] ?? {})
}

/**
 * 部分更新账号画像，未提供的字段保持原值。
 * @param update 已通过 accountProfileUpdateSchema 校验的字段。
 * @returns 更新后的完整画像。
 * @throws 数据库写入失败时抛出原始错误。
 * @remarks 行不存在时会自动插入（兼容未跑迁移种子数据的库）。
 */
export async function updateAccountProfile(update: AccountProfileUpdate): Promise<AccountProfile> {
  const { updatedAt: _updatedAt, ...current } = await getAccountProfile()
  const next = { ...current, ...update }
  const result = await pool.query(
    `INSERT INTO account_profile (id, positioning, audience, goal, stage, content_pillars, persona, avoid, benchmark_accounts, updated_at)
     VALUES (1, $1, $2, $3, $4, $5::jsonb, $6, $7, $8, NOW())
     ON CONFLICT (id) DO UPDATE SET
       positioning = EXCLUDED.positioning, audience = EXCLUDED.audience, goal = EXCLUDED.goal, stage = EXCLUDED.stage,
       content_pillars = EXCLUDED.content_pillars, persona = EXCLUDED.persona, avoid = EXCLUDED.avoid,
       benchmark_accounts = EXCLUDED.benchmark_accounts, updated_at = NOW()
     RETURNING *`,
    [next.positioning, next.audience, next.goal, next.stage, JSON.stringify(next.contentPillars), next.persona, next.avoid, next.benchmarkAccounts],
  )
  return mapAccountProfile(result.rows[0])
}

/**
 * 生成选题去重用的标题键：去掉所有空白并统一小写。
 * @param title 选题标题。
 * @returns 去重键。
 */
export function topicTitleKey(title: string): string {
  return title.replace(/\s+/g, '').toLowerCase()
}

function mapTopic(row: Record<string, unknown>): Topic {
  return {
    id: String(row.id),
    title: String(row.title),
    angle: String(row.angle ?? ''),
    rationale: String(row.rationale ?? ''),
    pillar: row.pillar === null || row.pillar === undefined ? null : String(row.pillar),
    note: String(row.note ?? ''),
    status: row.status as Topic['status'],
    source: row.source as Topic['source'],
    sourceItemId: row.source_item_id === null || row.source_item_id === undefined ? null : String(row.source_item_id),
    sourceItemTitle: row.source_item_title === null || row.source_item_title === undefined ? null : String(row.source_item_title),
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    sourceLinks: (row.source_links ?? []) as Topic['sourceLinks'],
    createdAt: new Date(row.created_at as Date | string).toISOString(),
    updatedAt: new Date(row.updated_at as Date | string).toISOString(),
  }
}

/**
 * 列出选题，按最近更新排序。
 * @param status 可选，只返回该状态的选题。
 * @returns 选题列表。
 * @throws 数据库查询失败时抛出原始错误。
 */
export async function listTopics(status?: TopicStatus): Promise<Topic[]> {
  const result = status
    ? await pool.query('SELECT * FROM topics WHERE status = $1 ORDER BY updated_at DESC', [status])
    : await pool.query('SELECT * FROM topics ORDER BY updated_at DESC')
  return result.rows.map(mapTopic)
}

/**
 * 新建选题；与未放弃的选题标题重复（忽略空白和大小写）时不新建，返回已有选题。
 * @param input 已通过 topicCreateSchema 校验的选题。
 * @returns topic 为新建或已有的选题，created 表示是否新建。
 * @throws 数据库写入失败时抛出原始错误。
 * @remarks 依赖部分唯一索引 topics_active_title_key，并发重复提交也只会保留一条。
 */
export async function createTopic(input: TopicCreate): Promise<{ topic: Topic; created: boolean }> {
  const key = topicTitleKey(input.title)
  const inserted = await pool.query(
    `INSERT INTO topics (id, title, title_key, angle, rationale, pillar, source, source_item_id, source_item_title, score, source_links, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
     ON CONFLICT (title_key) WHERE status <> 'dropped' DO NOTHING
     RETURNING *`,
    [randomUUID(), input.title, key, input.angle, input.rationale, input.pillar, input.source, input.sourceItemId, input.sourceItemTitle, input.score, JSON.stringify(input.sourceLinks), input.note],
  )
  if (inserted.rowCount) return { topic: mapTopic(inserted.rows[0]), created: true }
  const existing = await pool.query(`SELECT * FROM topics WHERE title_key = $1 AND status <> 'dropped' LIMIT 1`, [key])
  return { topic: mapTopic(existing.rows[0]), created: false }
}

/**
 * 部分更新选题，未提供的字段保持原值。
 * @param id 选题 id。
 * @param update 已通过 topicUpdateSchema 校验的字段。
 * @returns 更新后的选题；不存在时返回 null。
 * @throws Error 改名或恢复后与另一个未放弃的选题重复时抛出「已存在同名选题」；其余数据库错误原样抛出。
 */
export async function updateTopic(id: string, update: TopicUpdate): Promise<Topic | null> {
  const current = await pool.query('SELECT * FROM topics WHERE id = $1', [id])
  if (!current.rowCount) return null
  const next = { ...mapTopic(current.rows[0]), ...update }
  try {
    const result = await pool.query(
      `UPDATE topics SET title = $2, title_key = $3, angle = $4, rationale = $5, pillar = $6, note = $7, status = $8, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id, next.title, topicTitleKey(next.title), next.angle, next.rationale, next.pillar, next.note, next.status],
    )
    return result.rowCount ? mapTopic(result.rows[0]) : null
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw new Error('已存在同名选题')
    throw error
  }
}

/**
 * 删除选题。
 * @param id 选题 id。
 * @returns 是否删除了一条记录。
 * @throws 数据库写入失败时抛出原始错误。
 */
export async function deleteTopic(id: string): Promise<boolean> {
  const result = await pool.query('DELETE FROM topics WHERE id = $1', [id])
  return Boolean(result.rowCount)
}

function mapStudioDraftRecord(row: Record<string, unknown>): StudioDraftRecord {
  const iso = (value: unknown) => new Date(value as Date | string).toISOString()
  return {
    id: String(row.id),
    title: String(row.title),
    sourceKind: row.source_kind as StudioDraftRecord['sourceKind'],
    sourceTitle: String(row.source_title ?? ''),
    sourceUrl: String(row.source_url ?? ''),
    ownWork: Boolean(row.own_work),
    hasCards: Boolean(row.has_cards),
    topicId: row.topic_id === null || row.topic_id === undefined ? null : String(row.topic_id),
    status: row.status as DraftLinkStatus,
    linkMethod: (row.link_method ?? null) as DraftLinkMethod | null,
    linkScore: row.link_score === null || row.link_score === undefined ? null : Number(row.link_score),
    sourceItemId: row.source_item_id === null || row.source_item_id === undefined ? null : String(row.source_item_id),
    rejectedItemIds: (row.rejected_item_ids ?? []) as string[],
    exportedAt: row.exported_at ? iso(row.exported_at) : null,
    linkedAt: row.linked_at ? iso(row.linked_at) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  }
}

/**
 * 记录内容工坊草稿被导出（或复制文案）：不存在时新建，已存在时更新标题与素材信息并把导出时间刷新为现在，不改变关联状态与草稿内容。
 * @param input 已通过 studioDraftRecordInputSchema 校验的草稿信息。
 * @returns 保存后的记录。
 * @throws 数据库写入失败时抛出原始错误。
 */
export async function saveStudioDraftRecord(input: StudioDraftRecordInput): Promise<StudioDraftRecord> {
  const result = await pool.query(
    `INSERT INTO studio_drafts (id, title, source_kind, source_title, source_url, own_work, has_cards, topic_id, exported_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title, source_kind = EXCLUDED.source_kind, source_title = EXCLUDED.source_title,
       source_url = EXCLUDED.source_url, own_work = EXCLUDED.own_work, has_cards = EXCLUDED.has_cards,
       topic_id = COALESCE(EXCLUDED.topic_id, studio_drafts.topic_id), exported_at = NOW(), updated_at = NOW()
     RETURNING *`,
    [input.id, input.title, input.sourceKind, input.sourceTitle, input.sourceUrl, input.ownWork, input.hasCards, input.topicId],
  )
  return mapStudioDraftRecord(result.rows[0])
}

/**
 * 列出草稿记录，按导出时间倒序。
 * @param status 可选，只返回该关联状态的记录。
 * @returns 草稿记录列表。
 * @throws 数据库查询失败时抛出原始错误。
 */
export async function listStudioDraftRecords(status?: DraftLinkStatus): Promise<StudioDraftRecord[]> {
  const result = status
    ? await pool.query('SELECT * FROM studio_drafts WHERE status = $1 ORDER BY exported_at DESC', [status])
    : await pool.query('SELECT * FROM studio_drafts ORDER BY exported_at DESC')
  return result.rows.map(mapStudioDraftRecord)
}

/**
 * 把草稿关联（或建议关联）到一篇笔记。
 * @param id 草稿 id。
 * @param link sourceItemId、关联方式、相似度和状态（linked 或 suggested）。
 * @returns 更新后的记录；草稿不存在时返回 null。
 * @throws Error 该笔记已关联到其他草稿时抛出「这篇笔记已关联到其他草稿」；其余数据库错误原样抛出。
 */
export async function linkStudioDraftRecord(id: string, link: { sourceItemId: string; method: DraftLinkMethod; score: number | null; status: 'linked' | 'suggested' }): Promise<StudioDraftRecord | null> {
  try {
    const result = await pool.query(
      `UPDATE studio_drafts SET status = $2, link_method = $3, link_score = $4, source_item_id = $5,
         linked_at = CASE WHEN $2 = 'linked' THEN NOW() ELSE NULL END, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id, link.status, link.method, link.score, link.sourceItemId],
    )
    return result.rowCount ? mapStudioDraftRecord(result.rows[0]) : null
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw new Error('这篇笔记已关联到其他草稿')
    throw error
  }
}

/**
 * 否决草稿当前的关联建议：记下这篇笔记以后不再建议，并恢复为待关联。
 * @param id 草稿 id。
 * @returns 更新后的记录；草稿不存在或当前不是待确认状态时返回 null。
 * @throws 数据库写入失败时抛出原始错误。
 */
export async function rejectStudioDraftSuggestion(id: string): Promise<StudioDraftRecord | null> {
  const result = await pool.query(
    `UPDATE studio_drafts SET rejected_item_ids = rejected_item_ids || to_jsonb(source_item_id),
       status = 'pending', link_method = NULL, link_score = NULL, source_item_id = NULL, linked_at = NULL, updated_at = NOW()
     WHERE id = $1 AND status = 'suggested' RETURNING *`,
    [id],
  )
  return result.rowCount ? mapStudioDraftRecord(result.rows[0]) : null
}

/**
 * 取消草稿的关联或关联建议，恢复为待关联。
 * @param id 草稿 id。
 * @returns 更新后的记录；草稿不存在时返回 null。
 * @throws 数据库写入失败时抛出原始错误。
 */
export async function unlinkStudioDraftRecord(id: string): Promise<StudioDraftRecord | null> {
  const result = await pool.query(
    `UPDATE studio_drafts SET status = 'pending', link_method = NULL, link_score = NULL, source_item_id = NULL, linked_at = NULL, updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [id],
  )
  return result.rowCount ? mapStudioDraftRecord(result.rows[0]) : null
}

function mapStudioDraftSummary(row: Record<string, unknown>): StudioDraftSummary {
  const iso = (value: unknown) => new Date(value as Date | string).toISOString()
  return {
    id: String(row.id),
    title: String(row.title),
    sourceKind: row.source_kind as StudioDraftSummary['sourceKind'],
    sourceTitle: String(row.source_title ?? ''),
    topicId: row.topic_id === null || row.topic_id === undefined ? null : String(row.topic_id),
    status: row.status as DraftLinkStatus,
    exportedAt: row.exported_at ? iso(row.exported_at) : null,
    linkedAt: row.linked_at ? iso(row.linked_at) : null,
    updatedAt: iso(row.updated_at),
    hasContent: Boolean(row.has_content),
  }
}

const summaryColumns = 'id, title, source_kind, source_title, topic_id, status, exported_at, linked_at, updated_at, content IS NOT NULL AS has_content'

/**
 * 保存（或更新）草稿箱中的草稿内容，同时同步标题、素材类型等摘要字段；不改变导出时间与关联状态。
 * @param draft 已通过 studioStoredDraftSchema 校验的草稿（必须带 id）。
 * @returns 保存后的草稿箱列表项。
 * @throws 数据库写入失败时抛出原始错误。
 */
export async function saveStudioDraftContent(draft: StudioStoredDraft): Promise<StudioDraftSummary> {
  const result = await pool.query(
    `INSERT INTO studio_drafts (id, title, source_kind, source_title, source_url, own_work, has_cards, topic_id, content)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title, source_kind = EXCLUDED.source_kind, source_title = EXCLUDED.source_title,
       source_url = EXCLUDED.source_url, own_work = EXCLUDED.own_work, has_cards = EXCLUDED.has_cards,
       topic_id = COALESCE(EXCLUDED.topic_id, studio_drafts.topic_id), content = EXCLUDED.content, updated_at = NOW()
     RETURNING ${summaryColumns}`,
    [draft.id, draft.copy.title.trim() || draft.source.title || '未命名草稿', draft.source.kind, draft.source.title, draft.source.url,
      draft.source.ownWork, Boolean(draft.cards), draft.topicId, JSON.stringify(draft)],
  )
  return mapStudioDraftSummary(result.rows[0])
}

/**
 * 列出草稿箱中的草稿（含仅有发布追踪信息的早期记录），按最近更新倒序，最多 200 条。
 * @returns 草稿箱列表项。
 * @throws 数据库查询失败时抛出原始错误。
 */
export async function listStudioDraftSummaries(): Promise<StudioDraftSummary[]> {
  const result = await pool.query(`SELECT ${summaryColumns} FROM studio_drafts ORDER BY updated_at DESC LIMIT 200`)
  return result.rows.map(mapStudioDraftSummary)
}

/**
 * 读取草稿箱中某篇草稿的完整内容。
 * @param id 草稿 id。
 * @returns 保存的草稿 JSON（未经校验）；草稿不存在或没有保存内容时返回 null。
 * @throws 数据库查询失败时抛出原始错误。
 */
export async function getStudioDraftContent(id: string): Promise<unknown | null> {
  const result = await pool.query('SELECT content FROM studio_drafts WHERE id = $1', [id])
  return result.rows[0]?.content ?? null
}

/**
 * 从草稿箱删除草稿。已关联到发布笔记的草稿不删除，避免丢失追踪数据。
 * @param id 草稿 id。
 * @returns deleted 已删除；linked 已关联发布笔记、未删除；missing 不存在。
 * @throws 数据库写入失败时抛出原始错误。
 */
export async function deleteStudioDraft(id: string): Promise<'deleted' | 'linked' | 'missing'> {
  const result = await pool.query(`DELETE FROM studio_drafts WHERE id = $1 AND status <> 'linked'`, [id])
  if (result.rowCount) return 'deleted'
  const existing = await pool.query('SELECT status FROM studio_drafts WHERE id = $1', [id])
  return existing.rowCount ? 'linked' : 'missing'
}
