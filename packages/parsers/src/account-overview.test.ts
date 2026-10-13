import assert from 'node:assert/strict'
import test from 'node:test'
import * as XLSX from 'xlsx'
import { parseXhsWorkbook, parseDateValue } from '@redscope/parsers'

test('keeps the standard account export recognizable when optional overview metrics are present', async () => {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['指标', '数值'],
    ['曝光', 100],
    ['观看', 50],
    ['点赞数', 8],
    ['评论数', 2],
    ['净涨粉', 3],
    ['主页访客', 7],
  ]), '账号总体观看数据')

  for (const name of ['曝光趋势', '观看趋势', '封面点击率趋势', '平均观看时长趋势', '观看总时长趋势', '视频完播率趋势', '点赞数趋势']) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['日期', '数值'],
      ['2026-09-16', 8],
    ]), name)
  }

  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  const result = await parseXhsWorkbook({
    bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    fileName: 'account.xlsx',
    fileSize: bytes.byteLength,
  })

  assert.equal(result.source, 'xiaohongshu-30-day')
  assert.equal(result.metrics.likes, 8)
  assert.equal(result.metrics.comments, 2)
  assert.equal(result.metrics.netFollowers, 3)
  assert.equal(result.metrics.profileVisitors, 7)
  assert.equal(result.metrics.favorites, undefined)
  assert.deepEqual(result.trends.likes?.map(({ date, value }) => ({ date, value })), [{ date: '2026-09-16', value: 8 }])
})

async function parseSheets(sheets: Record<string, unknown[][]>, fileName = '任意名称.xlsx') {
  const workbook = XLSX.utils.book_new()
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name)
  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  return parseXhsWorkbook({ bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, fileName, fileSize: bytes.length })
}

for (const [category, summary, metric, trend] of [
  ['发布', '总发布', 'totalPosts', '总发布趋势'],
  ['互动', '点赞', 'likes', '点赞趋势'],
  ['涨粉', '净涨粉', 'netFollowers', '净涨粉趋势'],
] as const) {
  test(`recognizes real ${category} export sheets regardless of filename`, async () => {
    const result = await parseSheets({
      [`账号总体${category}数据`]: [['指标', '数值'], [summary, 13]],
      [trend]: [['日期', '数值'], ['2026年10月12日', 0], ['2026年10月11日', 2], ['2026年10月11日', 5], ['无效日期', 3]],
    })
    assert.equal(result.source, 'xiaohongshu-30-day')
    assert.equal(result.metrics[metric], 13)
    assert.deepEqual(result.trends[metric]?.map(({ date, value }) => ({ date, value })), [{ date: '2026-10-11', value: 2 }, { date: '2026-10-12', value: 0 }])
    assert.equal(result.sheets[1].issueRows, 2)
    assert.ok(!result.warnings.some((warning) => warning.includes('通用表格')))
  })
}

test('supports all publishing counters and retains unrecognized sheets', async () => {
  const result = await parseSheets({
    账号总体发布数据: [['指标', '数值'], ['总发布', 13], ['发布视频', 3], ['发布图文', 10]],
    发布视频趋势: [['日期', '数值'], ['2026年10月12日', 1]],
    发布图文趋势: [['日期', '数值'], ['2026年10月12日', 2]],
    其他: [['名称', '数据'], ['附加数据', 7]],
  })
  assert.deepEqual(result.metrics, { totalPosts: 13, videoPosts: 3, imagePosts: 10 })
  assert.equal(result.trends.videoPosts?.[0].value, 1)
  assert.equal(result.trends.imagePosts?.[0].value, 2)
  assert.equal(result.sheets[3].recognizedAs, '通用数据表')
})

test('does not classify filenames or empty/malformed account sheets as account reports', async () => {
  for (const sheets of ([{ 普通数据: [['指标', '数值'], ['点赞', 3]] }, { 账号总体互动数据: [['指标', '数值'], ['点赞', '无效']] }, { 账号总体发布数据: [['错误表头', '数据'], ['总发布', 13]] }] as Array<Record<string, unknown[][]>>)) {
    assert.equal((await parseSheets(sheets, '近30日互动数据.xlsx')).source, 'generic-spreadsheet')
  }
})

test('rejects unreadable workbook bytes', async () => {
  await assert.rejects(parseXhsWorkbook({ bytes: new Uint8Array([0x50, 0x4b, 3, 4]).buffer, fileName: 'broken.xlsx', fileSize: 4 }))
})


test('calendar dates retain their day for Excel Date cells and slash-separated strings', () => {
  for (const input of [new Date(2026, 9, 12), '2026年10月12日', '2026/10/12', '2026-10-12']) {
    assert.equal(parseDateValue(input), '2026-10-12')
  }
  assert.equal(parseDateValue(1), '1900-01-01')
  for (const input of [null, undefined, new Date(NaN), '无效日期', '']) assert.equal(parseDateValue(input), null)
})
