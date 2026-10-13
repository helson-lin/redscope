import * as XLSXModule from 'xlsx'
import { buildContentItemId } from '@redscope/contracts'
import type { ContentItem, ImportedSheet, MetricKey, NoteDetail, NoteDetailMetricKey, NoteDetailSeriesMetricKey, NoteDetailSeriesPoint, TrendKey, TrendPoint, XhsImportResult } from '@redscope/contracts'

// xlsx 0.18 没有 exports 字段：打包器读 xlsx.mjs 只有命名导出；Node 按 CJS 加载时
// SSF 等成员只挂在 default 上。两种环境都要能跑（浏览器预览 + API 服务端解析）。
const XLSX: typeof XLSXModule = (XLSXModule as { default?: typeof XLSXModule }).default ?? XLSXModule

export type WorkbookInput = {
  bytes: ArrayBuffer
  fileName: string
  fileSize: number
}

const summaryMetricMap: Record<string, MetricKey> = {
  曝光: 'impressions',
  曝光数: 'impressions',
  观看: 'views',
  观看数: 'views',
  '封面点击率(%)': 'coverClickRate',
  封面点击率: 'coverClickRate',
  '平均观看时长(s)': 'averageWatchSeconds',
  '总观看时长(s)': 'totalWatchSeconds',
  '总完播率(%)': 'completionRate',
  视频完播率: 'completionRate',
  点赞: 'likes',
  点赞数: 'likes',
  评论: 'comments',
  评论数: 'comments',
  收藏: 'favorites',
  收藏数: 'favorites',
  分享: 'shares',
  分享数: 'shares',
  净涨粉: 'netFollowers',
  新增关注: 'newFollowers',
  取消关注: 'unfollows',
  主页访客: 'profileVisitors',
  总发布: 'totalPosts',
  发布视频: 'videoPosts',
  发布图文: 'imagePosts',
}

const accountSummarySheets = ['账号总体观看数据', '账号总体互动数据', '账号总体涨粉数据', '账号总体发布数据']

const trendSheetMap: Record<string, { key: TrendKey; label: string }> = {
  总发布趋势: { key: 'totalPosts', label: '总发布趋势' },
  发布视频趋势: { key: 'videoPosts', label: '发布视频趋势' },
  发布图文趋势: { key: 'imagePosts', label: '发布图文趋势' },
  净涨粉趋势: { key: 'netFollowers', label: '净涨粉趋势' },
  点赞趋势: { key: 'likes', label: '点赞趋势' },
  评论趋势: { key: 'comments', label: '评论趋势' },
  收藏趋势: { key: 'favorites', label: '收藏趋势' },
  分享趋势: { key: 'shares', label: '分享趋势' },
  曝光趋势: { key: 'impressions', label: '曝光趋势' },
  观看趋势: { key: 'views', label: '观看趋势' },
  封面点击率趋势: { key: 'coverClickRate', label: '封面点击率趋势' },
  平均观看时长趋势: { key: 'averageWatchSeconds', label: '平均观看时长趋势' },
  观看总时长趋势: { key: 'totalWatchSeconds', label: '观看总时长趋势' },
  视频完播率趋势: { key: 'completionRate', label: '视频完播率趋势' },
  点赞数趋势: { key: 'likes', label: '点赞数趋势' },
  评论数趋势: { key: 'comments', label: '评论数趋势' },
  收藏数趋势: { key: 'favorites', label: '收藏数趋势' },
  分享数趋势: { key: 'shares', label: '分享数趋势' },
  新增关注趋势: { key: 'newFollowers', label: '新增关注趋势' },
  取消关注趋势: { key: 'unfollows', label: '取消关注趋势' },
  主页访客趋势: { key: 'profileVisitors', label: '主页访客趋势' },
}

// 「基础数据总览」的 14 行标量：7 个基础过程指标 + 各自的粉丝占比拆分。
// 键名保留原表里的空格是因为源文件的指标名本身带一个尾随空格（如 "曝光数 "），
// 这里统一 trim 后再查表，所以字典本身不需要带空格。
const noteDetailScalarMap: Record<string, NoteDetailMetricKey> = {
  曝光数: 'impressions',
  观看数: 'views',
  '封面点击率(%)': 'coverClickRate',
  '平均观看时长(s)': 'averageWatchSeconds',
  '完播率(%)': 'completionRate',
  '2秒退出率(%)': 'exitRate2s',
  涨粉数: 'followersGained',
  曝光数粉丝占比: 'impressionsFanShare',
  '曝光数粉丝占比(%)': 'impressionsFanShare',
  观看数粉丝占比: 'viewsFanShare',
  '观看数粉丝占比(%)': 'viewsFanShare',
  封面点击率粉丝占比: 'coverClickRateFanShare',
  '封面点击率粉丝占比(%)': 'coverClickRateFanShare',
  平均观看时长粉丝占比: 'averageWatchSecondsFanShare',
  '平均观看时长粉丝占比(%)': 'averageWatchSecondsFanShare',
  完播率粉丝占比: 'completionRateFanShare',
  '完播率粉丝占比(%)': 'completionRateFanShare',
  '2秒退出率粉丝占比': 'exitRate2sFanShare',
  '2秒退出率粉丝占比(%)': 'exitRate2sFanShare',
}

// 日/小时维度工作表名去掉「（天）」「（小时）」后缀得到的基础名 → 过程指标。
// 日维度和小时维度用的基础名不完全一致（日维度是 "2s退出率"，
// 小时维度也是 "2s退出率"，但跟总览表里的 "2秒退出率" 不同写法），分别列出。
const noteDetailSeriesSheetMap: Record<string, NoteDetailSeriesMetricKey> = {
  曝光数: 'impressions',
  观看数: 'views',
  封面点击率: 'coverClickRate',
  平均观看时长: 'averageWatchSeconds',
  完播率: 'completionRate',
  '2s退出率': 'exitRate2s',
  涨粉数: 'followersGained',
}

function asCell(value: unknown): string | number | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  return String(value)
}

export function parseMetricNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return null

  const normalized = value
    .trim()
    .replace(/,/g, '')
    .replace(/%$/, '')
    .replace(/秒$/, '')
    .replace(/s$/i, '')
  if (!normalized) return null

  const result = Number(normalized)
  return Number.isFinite(result) ? result : null
}

function excelSerialToIso(serial: number): string | null {
  const decoded = XLSX.SSF.parse_date_code(serial)
  if (!decoded) return null
  return `${decoded.y}-${String(decoded.m).padStart(2, '0')}-${String(decoded.d).padStart(2, '0')}`
}

/**
 * Read an Excel date or calendar-date cell without shifting its day across time zones.
 * @param value Excel serial, local calendar Date, or date text.
 * @returns YYYY-MM-DD, or null for an unreadable value; no side effects.
 */
export function parseDateValue(value: unknown): string | null {
  if (typeof value === 'number') return excelSerialToIso(value)
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
  }
  if (typeof value !== 'string') return null

  const chineseDate = value.trim().match(/^(\d{4})(?:年|[-/])(\d{1,2})(?:月|[-/])(\d{1,2})日?$/)
  if (chineseDate) {
    return `${chineseDate[1]}-${chineseDate[2].padStart(2, '0')}-${chineseDate[3].padStart(2, '0')}`
  }

  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10)
}

export function parseDateTimeValue(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
  if (typeof value === 'number') {
    const decoded = XLSX.SSF.parse_date_code(value)
    if (!decoded) return null
    return new Date(Date.UTC(decoded.y, decoded.m - 1, decoded.d, decoded.H, decoded.M, decoded.S)).toISOString()
  }
  if (typeof value !== 'string') return null

  const match = value.trim().match(/^(\d{4})年(\d{1,2})月(\d{1,2})日(\d{1,2})时(\d{1,2})分(\d{1,2})秒$/)
  if (match) {
    const [, year, month, day, hour, minute, second] = match
    const localIso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute.padStart(2, '0')}:${second.padStart(2, '0')}+08:00`
    return new Date(localIso).toISOString()
  }

  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

// 小时级衰减曲线用 "2026年09月16日18时" 这种格式，只有小时没有分秒，
// parseDateTimeValue 的正则要求「时分秒」齐全所以吃不下，这里单独写一个，
// 按北京时间（+08:00）整点换算成 UTC，跟 parseDateTimeValue 的处理方式保持一致。
export function parseHourValue(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d{4})年(\d{1,2})月(\d{1,2})日(\d{1,2})时$/)
  if (!match) return null
  const [, year, month, day, hour] = match
  const localIso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:00:00+08:00`
  return new Date(localIso).toISOString()
}

// 日维度衰减曲线（"2026年09月16日"）也按北京时间当天 00:00 换算成 UTC 时刻，
// 这样跟小时维度的点存进同一张 occurred_at 列时可比、可排序。
function parseNoteDetailDayValue(value: unknown): string | null {
  const date = parseDateValue(value)
  if (!date) return null
  return new Date(`${date}T00:00:00+08:00`).toISOString()
}

function parseRatePercent(value: unknown) {
  const parsed = parseMetricNumber(value)
  if (parsed === null) return null
  if (typeof value === 'string' && value.trim().endsWith('%')) return parsed
  return parsed >= 0 && parsed <= 1 ? Number((parsed * 100).toFixed(6)) : parsed
}

function readWorkbook(fileName: string, buffer: ArrayBuffer) {
  if (/\.csv$/i.test(fileName)) {
    return XLSX.read(new TextDecoder('utf-8').decode(buffer), { type: 'string', cellDates: true })
  }
  return XLSX.read(buffer, { type: 'array', cellDates: true })
}

/**
 * Parse creator account, note list, note detail, or generic workbook data.
 * @param file Original bytes and file metadata; report detection uses sheet structure.
 * @returns Normalized metrics, dated trends, sheets, and validation warnings.
 * @throws If XLSX cannot read the supplied bytes. Does not persist data.
 */
export async function parseXhsWorkbook(file: WorkbookInput): Promise<XhsImportResult> {
  const workbook = readWorkbook(file.fileName, file.bytes)
  const metrics: Partial<Record<MetricKey, number>> = {}
  const trends: Partial<Record<TrendKey, TrendPoint[]>> = {}
  const warnings: string[] = []
  const contentItems: ContentItem[] = []
  const noteDetailMetrics: Partial<Record<NoteDetailMetricKey, number>> = {}
  const noteDetailSeries: NoteDetailSeriesPoint[] = []
  const allDates: string[] = []
  let totalRows = 0
  let recognizedContentSheet = false
  let hasExportLimitNotice = false

  const sheets: ImportedSheet[] = []
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: null,
      raw: true,
    })
    const contentHeaderIndex = matrix.findIndex((row) => row.some((cell) => cell === '笔记标题') && row.some((cell) => cell === '首次发布时间'))
    const headerIndex = contentHeaderIndex >= 0 ? contentHeaderIndex : 0
    const headers = (matrix[headerIndex] ?? []).map((cell) => String(cell ?? ''))
    const rows = matrix.slice(headerIndex + 1).map((row) => row.map(asCell))
    totalRows += rows.length
    if (contentHeaderIndex > 0 && String(matrix[0]?.[0] ?? '').includes('最多导出')) hasExportLimitNotice = true

    let recognizedAs = '通用数据表'
    let validRows = 0
    let issueRows = 0

    if (contentHeaderIndex >= 0) {
      recognizedAs = '笔记内容明细'
      recognizedContentSheet = true
      const column = Object.fromEntries(headers.map((header, index) => [header.trim(), index])) as Record<string, number>
      for (const row of rows) {
        if (!row.some((cell) => cell !== null)) continue
        const title = String(row[column['笔记标题']] ?? '').trim()
        const publishedAt = parseDateTimeValue(row[column['首次发布时间']])
        const contentType = String(row[column['体裁']] ?? '').trim()
        const impressions = parseMetricNumber(row[column['曝光']])
        const views = parseMetricNumber(row[column['观看量']])
        const coverClickRate = parseRatePercent(row[column['封面点击率']])
        const likes = parseMetricNumber(row[column['点赞']])
        const comments = parseMetricNumber(row[column['评论']])
        const favorites = parseMetricNumber(row[column['收藏']])
        const followersGained = parseMetricNumber(row[column['涨粉']])
        const shares = parseMetricNumber(row[column['分享']])
        const averageWatchSeconds = parseMetricNumber(row[column['人均观看时长']])
        const danmaku = parseMetricNumber(row[column['弹幕']])
        const numericValues = [impressions, views, coverClickRate, likes, comments, favorites, followersGained, shares, averageWatchSeconds, danmaku]

        if (!title || !publishedAt || !contentType || numericValues.some((value) => value === null)) {
          issueRows += 1
          continue
        }

        const publishedDate = publishedAt.slice(0, 10)
        allDates.push(publishedDate)
        contentItems.push({
          id: await buildContentItemId(publishedAt, title),
          title,
          publishedAt,
          contentType,
          impressions: impressions!,
          views: views!,
          coverClickRate: coverClickRate!,
          likes: likes!,
          comments: comments!,
          favorites: favorites!,
          followersGained: followersGained!,
          shares: shares!,
          averageWatchSeconds: averageWatchSeconds!,
          danmaku: danmaku!,
          cover: null,
          agentStatus: 'not-analyzed',
          agentAnalysis: null,
          topicSuggestions: [],
          analyzedAt: null,
          tags: [],
          agentError: null,
        })
        validRows += 1
      }
    } else if (accountSummarySheets.includes(sheetName)) {
      recognizedAs = '账号指标总览'
      rows.forEach((row) => {
        const metricName = String(row[0] ?? '').trim()
        const metricKey = summaryMetricMap[metricName]
        const value = parseMetricNumber(row[1])
        if (metricKey && value !== null) {
          metrics[metricKey] = value
          validRows += 1
        } else if (metricKey) {
          issueRows += 1
        } else {
          validRows += 1
        }
      })
    } else if (trendSheetMap[sheetName]) {
      const definition = trendSheetMap[sheetName]
      recognizedAs = definition.label
      const points: TrendPoint[] = []
      const seenDates = new Set<string>()

      rows.forEach((row) => {
        const date = parseDateValue(row[0])
        const value = parseMetricNumber(row[1])
        if (!date || value === null) {
          issueRows += 1
          return
        }
        if (seenDates.has(date)) {
          issueRows += 1
          return
        }
        seenDates.add(date)
        allDates.push(date)
        points.push({ date, value, rawValue: row[1] ?? '' })
        validRows += 1
      })

      trends[definition.key] = points.sort((a, b) => a.date.localeCompare(b.date))
    } else if (sheetName === '基础数据总览') {
      recognizedAs = '单篇数据总览'
      rows.forEach((row) => {
        const metricName = String(row[0] ?? '').trim()
        const metricKey = noteDetailScalarMap[metricName]
        const value = parseMetricNumber(row[1])
        if (metricKey && value !== null) {
          noteDetailMetrics[metricKey] = value
          validRows += 1
        } else if (metricKey) {
          issueRows += 1
        } else {
          validRows += 1
        }
      })
    } else if (/（(天|小时)）$/.test(sheetName) && noteDetailSeriesSheetMap[sheetName.replace(/（(天|小时)）$/, '')]) {
      const granularity: 'day' | 'hour' = sheetName.endsWith('（小时）') ? 'hour' : 'day'
      const metricKey = noteDetailSeriesSheetMap[sheetName.replace(/（(天|小时)）$/, '')]
      recognizedAs = `单篇${granularity === 'day' ? '日' : '小时'}趋势 · ${sheetName}`

      rows.forEach((row) => {
        const occurredAt = granularity === 'hour' ? parseHourValue(row[0]) : parseNoteDetailDayValue(row[0])
        const value = parseMetricNumber(row[1])
        if (!occurredAt || value === null) {
          issueRows += 1
          return
        }
        noteDetailSeries.push({ metric: metricKey, granularity, occurredAt, value, rawValue: row[1] ?? '' })
        validRows += 1
      })
    } else {
      validRows = rows.filter((row) => row.some((cell) => cell !== null)).length
      issueRows = rows.length - validRows
    }

    sheets.push({ name: sheetName, headers, rows, recognizedAs, validRows, issueRows })
  }

  const isXhs30DayExport = sheets.some((sheet) => accountSummarySheets.includes(sheet.name)
    && sheet.headers[0]?.trim() === '指标' && sheet.headers[1]?.trim() === '数值')
    && (Object.keys(metrics).length > 0 || Object.values(trends).some((points) => points?.length))
  // 用工作表名判定，不用文件名——文件名只是用户导出时保存的标题，不可靠。
  // 有「基础数据总览」且至少有一张「（天）」或「（小时）」结尾的表即可判定。
  const isNoteDetailExport = workbook.SheetNames.includes('基础数据总览')
    && workbook.SheetNames.some((name) => /（(天|小时)）$/.test(name))

  if (!isXhs30DayExport && !recognizedContentSheet && !isNoteDetailExport) {
    warnings.push('未识别为小红书账号或笔记数据模板，将按通用表格保留。')
  }
  if (recognizedContentSheet && hasExportLimitNotice) warnings.push('源文件仅包含当前排序下最多前 1000 条笔记。')
  const issueCount = sheets.reduce((sum, sheet) => sum + sheet.issueRows, 0)
  if (issueCount > 0) warnings.push(`${issueCount} 行数据无法识别或存在重复日期，已跳过。`)
  const inactiveDays = isXhs30DayExport ? (trends.views ?? []).filter((point) => point.value === 0).length : 0
  if (inactiveDays > 0) warnings.push(`${inactiveDays} 天观看数为 0，请确认是否为账号尚未开始统计。`)
  if (isNoteDetailExport) warnings.push('单篇数据明细无法自动关联笔记，请在下方手动选择对应笔记。')

  const uniqueDates = [...new Set(allDates)].sort()
  const noteDetail: NoteDetail | undefined = isNoteDetailExport
    ? { sourceItemId: '', metrics: noteDetailMetrics, series: noteDetailSeries }
    : undefined
  return {
    id: `${Date.now()}-${file.fileName}`,
    fileName: file.fileName,
    fileSize: file.fileSize,
    importedAt: new Date().toISOString(),
    source: recognizedContentSheet ? 'xiaohongshu-note-list' : isNoteDetailExport ? 'xiaohongshu-note-detail' : isXhs30DayExport ? 'xiaohongshu-30-day' : 'generic-spreadsheet',
    sheets,
    metrics,
    trends,
    totalRows,
    dateRange: uniqueDates.length
      ? { start: uniqueDates[0], end: uniqueDates[uniqueDates.length - 1] }
      : null,
    warnings,
    noteDetail,
    contentItems,
  }
}
