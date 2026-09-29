import { useEffect, useRef, useState } from 'react'
import { DownloadCloud, ImagePlus, Plus, Save, X } from 'lucide-react'
import { Loader } from '@/components/motion/loader'
import type { ContentItemSnapshot, ContentItemUpdate, NoteDetailSummary } from '@redscope/contracts'
import type { ContentItem } from '@/lib/xhs-import'
import { contentCoverUrl, fetchContentItemNoteDetail, fetchContentItemTimeline, triggerXhsNoteSync, updateContentItem } from '@/lib/import-api'
import { useXhsConnection } from '@/lib/hooks/use-xhs-connection'
import { toLocalDateTimeValue } from '@/lib/dashboard/format'

type EditableNumberKey = 'impressions' | 'views' | 'coverClickRate' | 'likes' | 'comments' | 'favorites' | 'followersGained' | 'shares' | 'averageWatchSeconds' | 'danmaku'

const editableNumberFields: Array<{ key: EditableNumberKey; label: string; step?: string }> = [
  { key: 'impressions', label: '曝光' },
  { key: 'views', label: '观看' },
  { key: 'coverClickRate', label: '封面点击率（%）', step: '0.1' },
  { key: 'likes', label: '点赞' },
  { key: 'comments', label: '评论' },
  { key: 'favorites', label: '收藏' },
  { key: 'followersGained', label: '涨粉' },
  { key: 'shares', label: '分享' },
  { key: 'averageWatchSeconds', label: '人均观看（秒）', step: '0.1' },
  { key: 'danmaku', label: '弹幕' },
]

export function ContentItemEditor({ importId, item, onCancel, onSaved, onUpdated }: {
  importId: string
  item: ContentItem
  onCancel: () => void
  onSaved: (item: ContentItem) => void
  onUpdated: (item: ContentItem) => void
}) {
  const [draft, setDraft] = useState(item)
  const [publishedAt, setPublishedAt] = useState(() => toLocalDateTimeValue(item.publishedAt))
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [coverPreview, setCoverPreview] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const coverInputRef = useRef<HTMLInputElement>(null)
  const [timeline, setTimeline] = useState<ContentItemSnapshot[]>([])
  const [timelineLoaded, setTimelineLoaded] = useState(false)
  const [noteDetail, setNoteDetail] = useState<NoteDetailSummary | null>(null)
  const [noteDetailLoaded, setNoteDetailLoaded] = useState(false)

  const { connection, runAndWait } = useXhsConnection()
  const [exportingDetail, setExportingDetail] = useState(false)
  const [detailMessage, setDetailMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)

  const [tags, setTags] = useState(item.tags)
  const [tagInput, setTagInput] = useState('')

  useEffect(() => {
    let cancelled = false
    setTimelineLoaded(false)
    fetchContentItemTimeline(item.id)
      .catch(() => [])
      .then((snapshots) => { if (!cancelled) { setTimeline(snapshots ?? []); setTimelineLoaded(true) } })
    return () => { cancelled = true }
  }, [item.id])

  useEffect(() => {
    let cancelled = false
    setNoteDetailLoaded(false)
    fetchContentItemNoteDetail(item.id)
      .catch(() => null)
      .then((detail) => { if (!cancelled) { setNoteDetail(detail); setNoteDetailLoaded(true) } })
    return () => { cancelled = true }
  }, [item.id])

  // 单篇明细不在定时同步里，按需针对这一篇导出；完成后重新读取过程指标
  const exportNoteDetail = async () => {
    setExportingDetail(true)
    setDetailMessage(null)
    try {
      const run = await runAndWait(() => triggerXhsNoteSync(item.id))
      const file = run?.files[0]
      if (!run) setDetailMessage({ tone: 'error', text: '等待导出结果超时，请稍后刷新查看。' })
      else if (run.error || file?.outcome === 'failed') setDetailMessage({ tone: 'error', text: run.error ?? file?.error ?? '导出失败，请稍后重试。' })
      else if (file?.outcome === 'unchanged') setDetailMessage({ tone: 'info', text: '明细与上次导出一致，没有新数据。' })
      else setNoteDetail(await fetchContentItemNoteDetail(item.id))
    } catch (cause) {
      setDetailMessage({ tone: 'error', text: cause instanceof Error ? cause.message : '导出失败，请稍后重试。' })
    } finally {
      setExportingDetail(false)
    }
  }

  useEffect(() => {
    setTags(item.tags)
  }, [item.id])

  const addTag = () => {
    const value = tagInput.trim()
    setTagInput('')
    if (!value) return
    if (value.length > 20) return setError('标签不能超过 20 个字符。')
    if (tags.includes(value)) return
    if (tags.length >= 8) return setError('最多添加 8 个标签。')
    setTags([...tags, value])
  }

  const removeTag = (tag: string) => setTags(tags.filter((existing) => existing !== tag))

  const tagsChanged = JSON.stringify(tags) !== JSON.stringify(item.tags)

  useEffect(() => {
    if (!coverFile) {
      setCoverPreview(null)
      return
    }
    const preview = URL.createObjectURL(coverFile)
    setCoverPreview(preview)
    return () => URL.revokeObjectURL(preview)
  }, [coverFile])

  const chooseCover = (file?: File) => {
    setError('')
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setError('封面仅支持 JPG、PNG 或 WebP 图片。')
    if (file.size > 8 * 1024 * 1024) return setError('封面不能超过 8 MB。')
    setCoverFile(file)
  }

  const save = async () => {
    if (!draft.title.trim() || !draft.contentType.trim()) return setError('标题和内容类型不能为空。')
    const parsedDate = new Date(publishedAt)
    if (Number.isNaN(parsedDate.getTime())) return setError('请选择有效的发布时间。')
    const update: ContentItemUpdate = {
      title: draft.title.trim(),
      publishedAt: parsedDate.toISOString(),
      contentType: draft.contentType.trim(),
      impressions: draft.impressions,
      views: draft.views,
      coverClickRate: draft.coverClickRate,
      likes: draft.likes,
      comments: draft.comments,
      favorites: draft.favorites,
      followersGained: draft.followersGained,
      shares: draft.shares,
      averageWatchSeconds: draft.averageWatchSeconds,
      danmaku: draft.danmaku,
      tags,
    }
    setSaving(true)
    setError('')
    try {
      onSaved(await updateContentItem(importId, item.id, update, coverFile ?? undefined))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，请稍后重试。')
    } finally {
      setSaving(false)
    }
  }

  const existingCover = item.cover ? contentCoverUrl(importId, item) : null

  return (
    <div className="grid gap-5 bg-[var(--surface-subtle)] p-5 sm:grid-cols-[150px_minmax(0,1fr)]">
      <div className="w-full max-w-[150px]">
        <p className="mb-2 text-xs font-medium text-[var(--muted-foreground)]">笔记封面</p>
        <div className="relative aspect-[3/4] overflow-hidden rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-inset)]">
          {(coverPreview || existingCover) ? <img src={coverPreview ?? existingCover!} alt={`${draft.title}封面`} className="h-full w-full object-cover" /> : <div className="flex h-full flex-col items-center justify-center px-4 text-center text-[var(--text-faint)]"><ImagePlus className="size-5" /><span className="mt-2 text-xs leading-4">上传封面后可用于作品诊断</span></div>}
        </div>
        <input ref={coverInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => chooseCover(event.target.files?.[0])} />
        <button type="button" onClick={() => coverInputRef.current?.click()} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"><ImagePlus className="size-3.5" />{item.cover ? '更换封面' : '上传封面'}</button>
        <p className="mt-1.5 text-xs leading-4 text-[var(--text-faint)]">JPG、PNG、WebP，最大 8 MB</p>
      </div>

      <div className="min-w-0">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.8fr)_minmax(140px,0.7fr)_minmax(190px,0.9fr)]">
          <label className="block"><span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">笔记标题</span><input readOnly value={draft.title} className="h-9 w-full cursor-not-allowed rounded-lg border border-[var(--border)] bg-[var(--surface-inset)] px-3 text-sm text-[var(--muted-foreground)] outline-none" /></label>
          <label className="block"><span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">内容类型</span><input readOnly value={draft.contentType} className="h-9 w-full cursor-not-allowed rounded-lg border border-[var(--border)] bg-[var(--surface-inset)] px-3 text-sm text-[var(--muted-foreground)] outline-none" /></label>
          <label className="block"><span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">发布时间</span><input type="datetime-local" readOnly value={publishedAt} className="h-9 w-full cursor-not-allowed rounded-lg border border-[var(--border)] bg-[var(--surface-inset)] px-3 text-xs text-[var(--muted-foreground)] outline-none" /></label>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {editableNumberFields.map((field) => <label key={field.key} className="block"><span className="mb-1.5 block text-xs text-[var(--muted-foreground)]">{field.label}</span><input type="number" readOnly min="0" step={field.step ?? '1'} value={draft[field.key]} className="h-9 w-full cursor-not-allowed rounded-lg border border-[var(--border)] bg-[var(--surface-inset)] px-3 text-xs tabular-nums text-[var(--muted-foreground)] outline-none" /></label>)}
        </div>

        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <p className="mb-2 text-xs font-medium text-[var(--muted-foreground)]">表现变化</p>
          {!timelineLoaded ? null : timeline.length <= 1 ? (
            <p className="text-xs text-[var(--text-faint)]">再次导入数据后可查看这篇笔记的表现变化。</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
              <table className="w-full min-w-[360px] text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[var(--border)] text-left text-[var(--text-faint)]">
                    <th className="px-3 py-2 font-medium">导入时间</th>
                    <th className="px-3 py-2 font-medium">曝光</th>
                    <th className="px-3 py-2 font-medium">观看</th>
                  </tr>
                </thead>
                <tbody>
                  {timeline.map((snapshot) => (
                    <tr key={snapshot.importId} className="border-b border-[var(--surface-inset)] text-[var(--text-body)] last:border-0">
                      <td className="px-3 py-2">{new Date(snapshot.importedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</td>
                      <td className="px-3 py-2">{snapshot.impressions.toLocaleString('zh-CN')}</td>
                      <td className="px-3 py-2">{snapshot.views.toLocaleString('zh-CN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-xs font-medium text-[var(--muted-foreground)]">过程指标</p>
            {connection?.status === 'active' && (
              <button type="button" onClick={() => void exportNoteDetail()} disabled={exportingDetail} className="flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-60">
                {exportingDetail ? <Loader variant="spinner" size={12} label="正在导出明细" /> : <DownloadCloud className="size-3.5" />}
                {exportingDetail ? '正在从小红书导出…' : noteDetail ? '更新明细' : '从小红书导出明细'}
              </button>
            )}
          </div>
          {detailMessage && <p role={detailMessage.tone === 'error' ? 'alert' : 'status'} className={`mb-2 text-xs ${detailMessage.tone === 'error' ? 'text-[var(--brand-accent-strong)]' : 'text-[var(--text-faint)]'}`}>{detailMessage.text}</p>}
          {!noteDetailLoaded ? null : !noteDetail ? (
            <p className="text-xs text-[var(--text-faint)]">暂无这篇笔记的单篇数据明细，{connection?.status === 'active' ? '从小红书导出' : '导入「数据明细表」'}后可查看 2 秒退出率、完播率等过程指标。</p>
          ) : (
            <div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {([
                  ['2 秒退出率', noteDetail.metrics.exitRate2s, '%'],
                  ['完播率', noteDetail.metrics.completionRate, '%'],
                  ['人均观看时长', noteDetail.metrics.averageWatchSeconds, 's'],
                  ['涨粉数', noteDetail.metrics.followersGained, ''],
                ] as const).map(([label, value, unit]) => (
                  <div key={label} className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
                    <p className="text-base font-semibold tabular-nums text-[var(--foreground)]">{value === undefined ? '—' : `${value}${unit}`}</p>
                    <p className="mt-0.5 text-xs text-[var(--text-faint)]">{label}</p>
                  </div>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-3">
                {([
                  ['曝光粉丝占比', noteDetail.metrics.impressionsFanShare],
                  ['观看粉丝占比', noteDetail.metrics.viewsFanShare],
                  ['完播粉丝占比', noteDetail.metrics.completionRateFanShare],
                ] as const).map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
                    <p className="text-sm font-medium tabular-nums text-[var(--text-body)]">{value === undefined ? '—' : `${value}%`}</p>
                    <p className="mt-0.5 text-xs text-[var(--text-faint)]">{label}</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-[var(--text-faint)]">数据来自 {new Date(noteDetail.importedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })} 导入的单篇数据明细</p>
            </div>
          )}
        </div>

        <div className="mt-5 border-t border-[var(--border)] pt-4">
          <p className="mb-2 text-xs font-medium text-[var(--muted-foreground)]">选题标签</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {tags.map((tag) => (
              <span key={tag} className="flex items-center gap-1 rounded-md bg-[var(--surface-inset)] px-2 py-1 text-xs text-[var(--text-secondary)]">
                {tag}
                <button type="button" onClick={() => removeTag(tag)} aria-label={`删除标签${tag}`} className="text-[var(--text-faint)] hover:text-[var(--brand-accent-strong)]"><X className="size-3" /></button>
              </span>
            ))}
            {tags.length === 0 && <span className="text-xs text-[var(--text-faint)]">暂无标签，可手动添加或通过 AI 诊断生成</span>}
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <input value={tagInput} onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addTag() } }} placeholder="输入标签后回车" maxLength={20} className="h-9 w-40 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-2.5 text-base text-[var(--text-body)] outline-none focus:border-[var(--border-strong)]" />
            <button type="button" onClick={addTag} disabled={!tagInput.trim()} className="flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-50"><Plus className="size-3" />添加</button>
          </div>
        </div>

        {error && <p role="alert" className="mt-3 text-xs text-[var(--brand-accent-strong)]">{error}</p>}
        <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={onCancel} disabled={saving} className="rounded-lg px-3 py-2 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-inset)] disabled:opacity-50">关闭</button><button type="button" onClick={() => void save()} disabled={saving || (!coverFile && !tagsChanged)} className="flex items-center gap-1.5 rounded-lg bg-[var(--foreground)] px-3.5 py-2 text-xs font-medium text-white hover:bg-[var(--foreground)] disabled:cursor-not-allowed disabled:opacity-45">{saving ? <Loader variant="spinner" size={14} label="保存中" /> : <Save className="size-3.5" />}{saving ? '保存中' : coverFile && tagsChanged ? '保存封面和标签' : coverFile ? '保存封面' : tagsChanged ? '保存标签' : '保存'}</button></div>
      </div>
    </div>
  )
}
