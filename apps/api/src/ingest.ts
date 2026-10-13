import { createHash } from 'node:crypto'
import { xhsImportResultSchema, type XhsImportResult } from '@redscope/contracts'
import { parseXhsWorkbook } from '@redscope/parsers'
import { getLatestContentSha256, saveImport, type ImportOrigin } from './db.ts'
import { checkContentFluctuations } from './fluctuation.ts'
import { runDraftMatching } from './published.ts'
import { dbPublishedStore } from './published-store.ts'
import { deleteImportFile, uploadImportFile } from './storage.ts'

export const maxImportFileBytes = 20 * 1024 * 1024

// 解析器在浏览器里提示用户手动选笔记；自动同步已带上笔记 ID，这条提示不再适用。
const noteDetailPickerWarning = '单篇数据明细无法自动关联笔记，请在下方手动选择对应笔记。'

// 只哈希工作表内容：文件名、导入 ID、导入时间每次都不同，不能参与去重。
export function contentSha256(data: XhsImportResult) {
  const canonical = JSON.stringify({
    source: data.source,
    noteSourceItemId: data.noteDetail?.sourceItemId ?? null,
    sheets: data.sheets.map((sheet) => [sheet.name, sheet.headers, sheet.rows]),
  })
  return createHash('sha256').update(canonical).digest('hex')
}

export async function persistImport(data: XhsImportResult, file: { bytes: Uint8Array; contentType: string }, origin: ImportOrigin) {
  const storedFile = await uploadImportFile({
    importId: data.id,
    name: data.fileName,
    contentType: file.contentType,
    bytes: file.bytes,
  })
  const persisted = { ...data, storedFile }
  try {
    await saveImport(persisted, { origin, contentSha256: contentSha256(data) })
  } catch (error) {
    await deleteImportFile(storedFile.key).catch((cleanupError) => console.error('Failed to clean up uploaded object', cleanupError))
    throw error
  }
  // 波动检测要读刚写入的这次快照和上一次比较，放在导入成功之后异步做，不阻塞导入响应
  void checkContentFluctuations(persisted).catch((error) => console.error('笔记数据波动检测失败', error))
  // 新的笔记列表可能包含内容工坊草稿发布后的笔记，异步按标题关联
  if (persisted.source === 'xiaohongshu-note-list') {
    void runDraftMatching(dbPublishedStore, persisted.contentItems).catch((error) => console.error('草稿与笔记关联失败', error))
  }
  return persisted
}

export type IngestOutcome =
  | { outcome: 'imported'; data: XhsImportResult }
  | { outcome: 'unchanged'; source: XhsImportResult['source'] }

// 服务端版本的「解析 → 校验 → 入库」，给自动同步用；内容与同来源最近一次导入一致时跳过。
export async function ingestExportFile(input: {
  bytes: Uint8Array
  fileName: string
  contentType: string
  noteSourceItemId: string | null
}): Promise<IngestOutcome> {
  if (!/\.(xlsx|xls|csv)$/i.test(input.fileName)) throw new Error('导出文件不是 XLSX、XLS 或 CSV')
  if (input.bytes.byteLength > maxImportFileBytes) throw new Error('导出文件超过 20 MB')

  const bytes = input.bytes.buffer.slice(input.bytes.byteOffset, input.bytes.byteOffset + input.bytes.byteLength) as ArrayBuffer
  const draft = await parseXhsWorkbook({ bytes, fileName: input.fileName, fileSize: input.bytes.byteLength })
  if (draft.noteDetail) {
    if (!input.noteSourceItemId) throw new Error('单篇数据明细缺少笔记 ID')
    draft.noteDetail.sourceItemId = input.noteSourceItemId
    draft.warnings = draft.warnings.filter((warning) => warning !== noteDetailPickerWarning)
  }

  const parsed = xhsImportResultSchema.safeParse(draft)
  if (!parsed.success) throw new Error(`导出文件格式不正确：${parsed.error.issues[0]?.message ?? '未知错误'}`)
  const data = parsed.data

  const latest = await getLatestContentSha256(data.source, data.noteDetail?.sourceItemId ?? null)
  if (latest === contentSha256(data)) return { outcome: 'unchanged', source: data.source }

  return { outcome: 'imported', data: await persistImport(data, { bytes: input.bytes, contentType: input.contentType }, 'xhs-sync') }
}
