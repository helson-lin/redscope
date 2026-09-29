import assert from 'node:assert/strict'
import test from 'node:test'
import * as XLSX from 'xlsx'
import { parseXhsWorkbook } from '@redscope/parsers'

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
