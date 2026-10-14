'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, CheckCircle2, Download, FilePlus2, FolderOpen, LayoutTemplate, Lightbulb, Link2, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react'
import { studioCardsSchema, studioCardThemeSchema, studioDraftSchema, studioStoredDraftSchema, studioSourceKindLabels, studioSourceKindSchema, type StudioCard, type StudioCards, type StudioDraft, type StudioSourceKind, type Topic } from '@redscope/contracts'
import { fetchDraftSummaries, fetchStoredDraft, fetchTopics, recordStudioDraft, saveStoredDraft, updateTopic } from '../../lib/import-api'
import { latestDraftForTopic, parseStoredDraft } from '../../lib/drafts'
import { DraftBoxDialog } from './draft-box-dialog'
import { CardImagePicker } from './card-image-picker'
import { studioDraftRecordInput } from '../../lib/published'
import { topicStudioBrief, topicStudioDirection } from '../../lib/topics'
import { cardThemes, renderStudioCards, studioCardsProblems } from '../../lib/studio-cards'
import { buildPublicationBundle, publicationText, studioPublicationProblems } from '../../lib/studio-export'
import { referenceAuthor, studioImageProxyUrl } from '../../lib/studio-reference-images'

const storageKey = 'redscope.studio.draft.v1'
const inputClass = 'w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2.5 text-sm outline-none focus:border-[var(--brand-accent)] focus:ring-2 focus:ring-[var(--brand-accent-tint)] disabled:opacity-60'
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-accent)] disabled:opacity-50 disabled:cursor-not-allowed'

const sourceFields: Record<StudioSourceKind, { label: string; placeholder: string; hint: string }> = {
  x: { label: 'X 推文链接', placeholder: 'https://x.com/…/status/…', hint: '读取推文正文和原图，可用视觉模型分析配图。' },
  github: { label: 'GitHub 链接', placeholder: 'https://github.com/用户名/仓库名', hint: '读取仓库简介、README；链接到某个 Release 时同时读取更新说明。' },
  web: { label: '网页文章链接', placeholder: 'https://…', hint: '读取公开网页的正文文字。需要登录或由脚本渲染的页面可能读不到，可改用「粘贴文本」。' },
  text: { label: '来源链接', placeholder: '选填，仅用于标注来源', hint: '粘贴笔记、文档或草稿；AI 只依据这些文字创作。' },
  topic: { label: '', placeholder: '', hint: 'AI 按选题用通用知识写完整内容，并列出发布前需要核对的说法；只有需要你本人信息的地方才会标成【待补充】。' },
}

function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }))
  const link = document.createElement('a'); link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Display the material-to-Xiaohongshu editor (X post, GitHub repo, web article or pasted text), source analysis,
 * original X reference images and export actions.
 * @param props.initialDraft Optional schema-valid initial draft for embedded previews and tests.
 * @param props.topicId Optional topic-library id; opens that topic's latest unpublished draft from the draft box when
 * one exists, otherwise prefills a topic-based draft. Moves the topic to 「创作中」 and offers marking it 「已发布」.
 * An unknown id shows an inline error and the editor still works.
 * @param props.draftId Optional draft-box id to open; takes precedence over topicId and the browser cache.
 * @returns An accessible responsive creation workspace.
 * @remarks Preserves overlong generated text, identifies exact publication issues and
 * blocks export until edits meet platform limits. Drafts autosave to the server draft box (about 1 s after the last edit) and to
 * this browser as a cache; generating a new draft keeps earlier ones in the draft box. User actions fetch authenticated generation, write the
 * clipboard and download a ZIP; errors are displayed inline. Never publishes a note.
 */
export function StudioWorkspace({ initialDraft = null, topicId = null, draftId = null }: { initialDraft?: StudioDraft | null; topicId?: string | null; draftId?: string | null } = {}) {
  const [kind, setKind] = useState<StudioSourceKind>(initialDraft?.source.kind ?? 'x')
  const [url, setUrl] = useState(initialDraft?.source.url ?? '')
  const [text, setText] = useState(''); const [images, setImages] = useState(''); const [direction, setDirection] = useState('')
  const [draft, setDraft] = useState<StudioDraft | null>(initialDraft)
  const [tagsText, setTagsText] = useState(initialDraft?.copy.tags.map((tag) => `#${tag}`).join(' ') ?? '')
  const [selectedImages, setSelectedImages] = useState<string[]>(initialDraft?.source.images ?? [])
  const [addWatermark, setAddWatermark] = useState(!initialDraft?.source.ownWork)
  const [ownWork, setOwnWork] = useState(initialDraft?.source.ownWork ?? false)
  const [author, setAuthor] = useState(initialDraft ? referenceAuthor(initialDraft.source) : '')
  const [busy, setBusy] = useState(false); const [exporting, setExporting] = useState(false)
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [restored, setRestored] = useState(false)
  const [topic, setTopic] = useState<Topic | null>(null)
  const [draftBoxOpen, setDraftBoxOpen] = useState(false)
  const [saveState, setSaveState] = useState<{ status: 'idle' | 'saving' | 'saved' | 'invalid' | 'error'; at?: string }>({ status: 'idle' })
  // 最近一次已保存（或刚从服务端打开）的草稿内容，内容没变时不重复保存
  const lastSaved = useRef('')
  const [cardsBusy, setCardsBusy] = useState(false); const [includeCards, setIncludeCards] = useState(true)
  const [previews, setPreviews] = useState<string[]>([]); const [previewError, setPreviewError] = useState('')
  const cards = draft?.cards ?? null
  // 素材自带、可以放进卡片的图片：X 原图与 GitHub README 截图
  const imageCandidates = draft ? [...new Set([...draft.source.images, ...(draft.source.cardImages ?? [])])] : []
  const cardProblems = cards && includeCards ? studioCardsProblems(cards) : []
  // 导出与复制文案时，不导出卡片就不让卡片的编辑中状态影响文案校验
  const exportDraft = draft && (includeCards ? draft : { ...draft, cards: null })
  const request = useRef<AbortController | null>(null)
  const publicationProblems = draft ? studioPublicationProblems(draft.copy) : []
  const authorInvalid = Boolean(selectedImages.length && addWatermark && !/^@?[A-Za-z0-9_]{1,50}$/.test(author.trim()))

  // 把一篇完整草稿放进编辑器，并同步素材区、话题、水印等派生状态
  function applyDraft(next: StudioDraft) {
    lastSaved.current = JSON.stringify(next)
    setDraft(next); setSelectedImages(next.source.images); setAuthor(referenceAuthor(next.source)); setTagsText(next.copy.tags.map((tag) => `#${tag}`).join(' '))
    setKind(next.source.kind); setUrl(next.source.url); setOwnWork(next.source.ownWork); setAddWatermark(!next.source.ownWork)
    setText(next.source.mode === 'manual' && (next.source.kind === 'text' || next.source.kind === 'topic') ? next.source.text : '')
  }

  async function openStoredDraft(id: string, message = '已打开草稿箱中的草稿') {
    const stored = await fetchStoredDraft(id)
    applyDraft(stored); setNotice(message); setError('')
    if (stored.topicId) fetchTopics().then((topics) => setTopic(topics.find((item) => item.id === stored.topicId) ?? null)).catch(() => setTopic(null))
    else setTopic(null)
    return stored
  }

  useEffect(() => {
    if (!initialDraft && !draftId && !topicId) {
      try {
        const stored = localStorage.getItem(storageKey)
        const parsed = stored ? parseStoredDraft(JSON.parse(stored)) : null
        // 浏览器缓存里的草稿不一定在服务端草稿箱里（例如草稿箱上线前生成的），恢复后保存一次
        if (parsed) { applyDraft(parsed); lastSaved.current = ''; setNotice('已恢复此浏览器中的草稿') }
      } catch { /* Storage may be unavailable; editor still works. */ }
    }
    setRestored(true)
    return () => request.current?.abort()
  }, [initialDraft, draftId, topicId])

  useEffect(() => {
    if (!draftId) return
    openStoredDraft(draftId).catch((cause) => setError(cause instanceof Error ? `草稿打开失败：${cause.message}` : '草稿打开失败'))
  }, [draftId])

  useEffect(() => {
    if (!topicId || draftId) return
    let cancelled = false
    Promise.all([fetchTopics(), fetchDraftSummaries().catch(() => [])]).then(async ([topics, summaries]) => {
      const found = topics.find((item) => item.id === topicId)
      if (cancelled) return
      if (!found) { setError('没有找到这个选题，可能已被删除'); return }
      setTopic(found); setDirection(topicStudioDirection(found))
      const existing = latestDraftForTopic(summaries, found.id)
      if (existing) {
        // 这个选题已经写过：打开最近的草稿继续，而不是覆盖
        await openStoredDraft(existing.id, '已打开这个选题之前的草稿，可以继续编辑').catch((cause) => setError(cause instanceof Error ? `草稿打开失败：${cause.message}` : '草稿打开失败'))
        if (!cancelled) setTopic(found)
      } else {
        // 默认直接按选题创作；需要时仍可切换成推文、GitHub 等素材，创作方向里保留选题信息
        lastSaved.current = ''; setDraft(null); setKind('topic'); setText(topicStudioBrief(found)); setUrl('')
      }
      if (found.status === 'idea' || found.status === 'planned') {
        const saved = await updateTopic(found.id, { status: 'drafting' })
        if (!cancelled) setTopic(saved)
      }
    }).catch((cause) => { if (!cancelled) setError(cause instanceof Error ? `选题读取失败：${cause.message}` : '选题读取失败') })
    return () => { cancelled = true }
  }, [topicId, draftId])

  // 自动保存到服务端草稿箱：停止编辑约 1 秒后保存；内容没变不保存；不合规（如字段为空）时提示而不保存
  useEffect(() => {
    if (!restored || !draft) return
    if (!draft.id) { setDraft({ ...draft, id: crypto.randomUUID() }); return }
    const serialized = JSON.stringify(draft)
    if (serialized === lastSaved.current) return
    const parsed = studioStoredDraftSchema.safeParse(draft)
    if (!parsed.success) { setSaveState({ status: 'invalid' }); return }
    const timer = setTimeout(() => {
      setSaveState({ status: 'saving' })
      saveStoredDraft(parsed.data)
        .then(() => { lastSaved.current = serialized; setSaveState({ status: 'saved', at: new Date().toISOString() }) })
        .catch(() => setSaveState({ status: 'error' }))
    }, 800)
    return () => clearTimeout(timer)
  }, [draft, restored])

  useEffect(() => {
    if (!cards) { setPreviews([]); return }
    let cancelled = false; let urls: string[] = []
    // 预览只渲染非空要点；导出前仍按完整规则校验
    const renderable: StudioCards = { ...cards, cards: cards.cards.map((card) => ({ ...card, points: card.points.filter((point) => point.trim()) })) }
    const timer = setTimeout(() => {
      renderStudioCards(renderable, draft?.cardTheme ?? 'paper').then((images) => {
        if (cancelled) return
        urls = images.map((image) => URL.createObjectURL(image)); setPreviews(urls); setPreviewError('')
      }).catch((cause) => { if (!cancelled) setPreviewError(cause instanceof Error ? cause.message : '预览生成失败') })
    }, 300)
    return () => { cancelled = true; clearTimeout(timer); urls.forEach((url) => URL.revokeObjectURL(url)) }
  }, [cards, draft?.cardTheme])

  async function generateCards() {
    if (!draft) return
    setError(''); setNotice(''); setCardsBusy(true)
    try {
      const response = await fetch('/api/studio/cards', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: draft.source.kind, title: draft.copy.title, body: draft.copy.body, tags: draft.copy.tags, ownWork: draft.source.ownWork }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || '卡片生成失败')
      const generated = studioCardsSchema.parse(body.data)
      setDraft((current) => current ? { ...current, cards: generated } : current); setIncludeCards(true)
      setNotice('封面与卡片已生成，可以修改文字、切换模板后导出')
    } catch (cause) { setError(cause instanceof Error ? cause.message : '卡片生成失败') }
    finally { setCardsBusy(false) }
  }

  function updateCards(update: (current: StudioCards) => StudioCards) {
    setDraft((current) => current?.cards ? { ...current, cards: update(current.cards) } : current)
  }

  function updateCard(index: number, patch: Partial<StudioCard>) {
    updateCards((current) => ({ ...current, cards: current.cards.map((card, i) => i === index ? { ...card, ...patch } : card) }))
  }

  async function markTopicPublished() {
    if (!topic) return
    try { setTopic(await updateTopic(topic.id, { status: 'published' })); setNotice(`选题「${topic.title}」已标记为已发布`) }
    catch (cause) { setError(cause instanceof Error ? cause.message : '选题状态更新失败') }
  }

  useEffect(() => {
    if (!restored || !draft) return
    // Keep the last restorable draft while an edit temporarily leaves fields empty.
    if (!draft.id || !studioStoredDraftSchema.safeParse(draft).success) return
    try { localStorage.setItem(storageKey, JSON.stringify(draft)) }
    catch { setNotice('浏览器无法保存草稿，请及时导出发布包') }
  }, [draft, restored])

  async function generate(event: React.FormEvent) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true)
    const controller = new AbortController(); request.current = controller
    const timer = setTimeout(() => controller.abort(), 150000)
    try {
      const response = await fetch('/api/studio/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal, body: JSON.stringify({ kind, url, text, images: kind === 'x' ? images.split(/\s+/).filter(Boolean) : [], direction, ownWork }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || '生成失败')
      const parsed = studioDraftSchema.parse(body.data)
      setDraft({ ...parsed, topicId: topic?.id ?? null }); setAddWatermark(!parsed.source.ownWork); setSelectedImages(parsed.source.images); setAuthor(referenceAuthor(parsed.source)); setTagsText(parsed.copy.tags.map((tag) => `#${tag}`).join(' ')); setNotice(`${parsed.source.images.length ? '草稿已生成，可以修改文案、选择原图和作者水印后导出' : '草稿已生成，可以修改文案后导出'}。编辑内容会自动保存到草稿箱${draft ? '，之前的草稿也保留在草稿箱' : ''}`)
    } catch (cause) { if (request.current === controller) setError(cause instanceof Error && cause.name === 'AbortError' ? '生成已取消或超时，可重试' : cause instanceof Error ? cause.message : '生成失败') }
    finally { clearTimeout(timer); if (request.current === controller) { setBusy(false); request.current = null } }
  }

  // 导出或复制文案即视为准备发布：记录到发布追踪，发布后按标题关联笔记。记录失败不影响导出。
  async function recordForTracking(current: StudioDraft) {
    const withId = current.id ? current : { ...current, id: crypto.randomUUID() }
    if (!current.id) setDraft((value) => value ? { ...value, id: withId.id } : value)
    try { await recordStudioDraft(studioDraftRecordInput(withId, topic?.id ?? null)); return '，已加入发布追踪' }
    catch { return '。发布追踪记录失败，可稍后重新导出或复制' }
  }

  async function exportBundle() {
    if (!draft) return
    setError(''); setNotice(''); setExporting(true)
    try { download(await buildPublicationBundle(exportDraft ?? draft, { images: selectedImages, watermark: addWatermark, author, includeCards }), `redscope-${draft.source.id}.zip`); const tracking = await recordForTracking(draft); setNotice(`${cards && includeCards ? '发布包已导出，按编号依次上传封面、卡片和参考图并复制文案' : '发布包已导出，解压后按需上传参考图并复制文案'}${tracking}`) }
    catch (cause) { setError(cause instanceof Error ? cause.message : '导出失败') }
    finally { setExporting(false) }
  }

  async function copyText() {
    if (!draft) return
    try { if (!navigator.clipboard) throw new Error('浏览器暂不支持复制，请导出文案或手动复制'); await navigator.clipboard.writeText(publicationText({ ...draft, cards: null })); setNotice(`文案已复制${await recordForTracking(draft)}`); setError('') }
    catch (cause) { setError(cause instanceof Error ? cause.message : '无法访问剪贴板，请从编辑区手动复制') }
  }

  function updateCopy(key: 'title' | 'body', value: string) {
    if (draft) setDraft({ ...draft, copy: { ...draft.copy, [key]: value } })
  }

  // 新建空白草稿：只清空编辑器，之前的草稿仍在服务端草稿箱
  function reset(message = '已新建空白草稿，之前的草稿保留在草稿箱') {
    lastSaved.current = ''
    setDraft(null); setSelectedImages([]); setAuthor(''); setTagsText(''); setUrl(''); setText(''); setImages(''); setDirection(''); setOwnWork(false); setAddWatermark(true); setError(''); setNotice(message); setTopic(null); setSaveState({ status: 'idle' })
    try { localStorage.removeItem(storageKey) } catch { /* No storage to clear. */ }
    if (window.location.search) window.history.replaceState(null, '', '/studio')
  }

  async function openFromDraftBox(id: string) {
    try {
      await openStoredDraft(id)
      window.history.replaceState(null, '', `/studio?draft=${id}`)
    } catch (cause) { setError(cause instanceof Error ? `草稿打开失败：${cause.message}` : '草稿打开失败') }
  }

  const saveLabel = saveState.status === 'saving' ? '正在保存…'
    : saveState.status === 'saved' && saveState.at ? `已保存到草稿箱 · ${new Date(saveState.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`
    : saveState.status === 'invalid' ? '有字段为空，暂未保存'
    : saveState.status === 'error' ? '保存失败，下次编辑时重试'
    : ''

  return <div className="mx-auto w-full max-w-7xl space-y-6 p-4 pb-12 md:p-8">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><p className="mb-2 text-xs font-medium tracking-[.16em] text-[var(--brand-accent)]">REDSCOPE / CREATE</p><h1 className="text-2xl font-semibold tracking-tight">一份素材，一篇新笔记。</h1><p className="mt-2 text-sm text-[var(--text-secondary)]">从 X 推文、GitHub 项目、网页文章或你自己的文字出发，整理成适合小红书的文案。</p></div>
      <div className="flex flex-wrap items-center gap-2">
        {saveLabel && <span role="status" className={`text-xs ${saveState.status === 'error' || saveState.status === 'invalid' ? 'text-[var(--status-warn-text)]' : 'text-[var(--text-faint)]'}`}>{saveLabel}</span>}
        <button type="button" onClick={() => setDraftBoxOpen(true)} className={`${buttonClass} border border-[var(--border)] py-2 hover:bg-[var(--surface-subtle)]`}><FolderOpen className="size-4" />草稿箱</button>
        <button type="button" onClick={() => reset()} disabled={busy || exporting} className={`${buttonClass} border border-[var(--border)] py-2 hover:bg-[var(--surface-subtle)]`}><FilePlus2 className="size-4" />新建草稿</button>
      </div>
    </header>
    {topic && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-sm">
      <span className="flex min-w-0 items-center gap-2"><Lightbulb className="size-4 shrink-0 text-[var(--brand-accent)]" /><span className="truncate">正在为选题「{topic.title}」创作 · {topic.status === 'published' ? '已发布' : '创作中'}</span></span>
      <span className="flex shrink-0 items-center gap-3">
        {topic.status !== 'published' && <button type="button" onClick={() => void markTopicPublished()} className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--foreground)]"><CheckCircle2 className="size-3.5" />标记为已发布</button>}
        <a href="/topics" className="text-xs text-[var(--text-secondary)] hover:text-[var(--foreground)]">返回选题库</a>
      </span>
      <p className="w-full text-xs text-[var(--text-faint)]">已按选题预填，可以直接生成完整草稿；发布前请核对 AI 列出的说法。也可以换成推文、GitHub、网页等素材来写。</p>
    </div>}
    <div aria-live="polite">{notice && <p className="rounded-lg bg-[var(--status-good-tint)] px-4 py-3 text-sm text-[var(--status-good-text)]">{notice}</p>}</div>
    {error && <p role="alert" className="rounded-lg bg-[var(--status-critical-tint)] px-4 py-3 text-sm text-[var(--status-critical-text)]">{error}</p>}
    <div className="grid items-start gap-6 xl:grid-cols-[340px_minmax(0,1fr)]">
      <form onSubmit={generate} className="space-y-5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
        <div className="flex items-center gap-2 text-sm font-semibold"><Link2 className="size-4 text-[var(--brand-accent)]" />01 / 提供素材</div>
        <div role="radiogroup" aria-label="素材类型" className="grid grid-cols-3 gap-1.5 rounded-lg bg-[var(--surface-inset)] p-1">
          {studioSourceKindSchema.options.map((option) => <button key={option} type="button" role="radio" aria-checked={kind === option} disabled={busy} onClick={() => { setKind(option); setError('') }} className={`rounded-md px-2 py-1.5 text-xs transition-colors ${kind === option ? 'bg-[var(--card)] font-medium text-[var(--foreground)] shadow-sm' : 'text-[var(--text-secondary)] hover:text-[var(--foreground)]'}`}>{studioSourceKindLabels[option]}</button>)}
        </div>
        {kind === 'topic' && <label className="block space-y-2 text-sm font-medium">选题说明<textarea required rows={6} maxLength={12000} placeholder={'选题：…\n切入角度：…'} value={text} onChange={(event) => setText(event.target.value)} className={inputClass} disabled={busy} /><span className="block text-xs font-normal text-[var(--text-faint)]">{sourceFields.topic.hint}</span></label>}
        {kind === 'text' && <label className="block space-y-2 text-sm font-medium">素材正文<textarea required rows={8} maxLength={12000} placeholder="粘贴你的笔记、文档或草稿" value={text} onChange={(event) => setText(event.target.value)} className={inputClass} disabled={busy} /></label>}
        {kind !== 'topic' && <label className="block space-y-2 text-sm font-medium">{sourceFields[kind].label}{kind === 'text' && <span className="font-normal text-[var(--text-faint)]"> 选填</span>}<input required={kind !== 'text'} type="url" maxLength={500} placeholder={sourceFields[kind].placeholder} value={url} onChange={(event) => setUrl(event.target.value)} className={inputClass} disabled={busy} /><span className="block text-xs font-normal text-[var(--text-faint)]">{sourceFields[kind].hint}</span></label>}
        <label className="block space-y-2 text-sm font-medium">创作方向 <span className="font-normal text-[var(--text-faint)]">选填</span><textarea rows={3} maxLength={500} placeholder="例如：面向独立开发者，提炼可以立即行动的建议" value={direction} onChange={(event) => setDirection(event.target.value)} className={inputClass} disabled={busy} /></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={ownWork} onChange={(event) => setOwnWork(event.target.checked)} disabled={busy} className="mt-0.5 accent-[var(--brand-accent)]" /><span>这是我自己的作品<span className="block text-xs text-[var(--text-faint)]">用第一人称写，导出时不加来源署名和原作者水印。</span></span></label>
        {kind === 'x' && <details className="rounded-lg bg-[var(--surface-subtle)] p-3"><summary className="cursor-pointer text-sm text-[var(--text-secondary)]">无法读取链接？手动补充素材</summary><div className="mt-4 space-y-4">
          <label className="block space-y-2 text-sm">推文原文<textarea rows={6} maxLength={12000} value={text} onChange={(event) => setText(event.target.value)} className={inputClass} disabled={busy} /><span className="block text-xs text-[var(--text-faint)]">填写原文后将直接使用这些素材，不再抓取链接。</span></label>
          <label className="block space-y-2 text-sm">原图链接<textarea rows={3} value={images} onChange={(event) => setImages(event.target.value)} placeholder="https://pbs.twimg.com/media/…" className={inputClass} disabled={busy} /><span className="block text-xs text-[var(--text-faint)]">最多 4 张，每行一个 X 原图地址。纯图片推文可以只补充原图。</span></label>
        </div></details>}
        <button type="submit" disabled={busy || exporting || (kind === 'text' || kind === 'topic' ? !text.trim() : !url.trim())} className={`${buttonClass} w-full bg-[var(--primary)] text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]`}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}{busy ? (kind === 'topic' ? '正在检索资料与创作…' : '正在读取与创作…') : draft ? '重新生成草稿' : '生成小红书草稿'}</button>
        {busy && <button type="button" onClick={() => request.current?.abort()} className={`${buttonClass} w-full bg-[var(--surface-inset)]`}>取消生成</button>}
        <p className="text-xs leading-5 text-[var(--text-faint)]">重新生成会得到一篇新草稿，当前草稿仍保留在草稿箱。{kind === 'x' ? '纯图片推文将依据画面内容创作，无法读取图片时会提示失败。' : ''}编辑内容会自动保存到草稿箱。</p>
      </form>
      {!draft ? <section className="flex min-h-[480px] flex-col justify-center rounded-xl border border-dashed border-[var(--border-strong)] p-8 md:p-12">
        <span className="text-xs tracking-widest text-[var(--text-faint)]">从素材到发布</span><h2 className="mt-4 text-xl font-medium">把有价值的观点，变成自己的表达。</h2><p className="mt-3 max-w-md text-sm leading-7 text-[var(--text-secondary)]">提供一条推文、一个 GitHub 项目、一篇网页文章或一段文字，自动提炼要点、改写成中文文案。推文的原图可以带作者署名一起导出。</p><ol className="mt-8 grid gap-4 sm:grid-cols-3">{['分析素材', '编辑文案与署名', '导出文案和参考图'].map((item, i) => <li key={item} className="space-y-3 rounded-lg bg-[var(--surface-inset)] p-4"><span className="text-xs text-[var(--brand-accent)]">0{i + 1}</span><p className="text-sm">{item}</p></li>)}</ol>
      </section> : <div className="min-w-0 space-y-5">
        <section className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-semibold">02 / 素材分析</h2>{draft.source.url && <a href={draft.source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">{draft.source.kind === 'x' ? '查看原推文' : '查看来源'} <ArrowUpRight className="size-3" /></a>}</div>
          <p className="whitespace-pre-wrap text-sm leading-7 text-[var(--text-body)]">{draft.copy.summary}</p>
          <details><summary className="cursor-pointer text-xs text-[var(--text-secondary)]">原始素材 · {studioSourceKindLabels[draft.source.kind]} · {draft.source.kind === 'x' ? `@${draft.source.author}` : draft.source.title || draft.source.author} · {draft.source.mode === 'manual' ? '手动素材' : '自动读取'}</summary><p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[var(--text-secondary)]">{draft.source.text || '纯图片推文，无文字正文。'}</p></details>
          {draft.source.kind !== 'x' ? null : draft.imageMode === 'vision' ? <details><summary className="cursor-pointer text-xs text-[var(--text-secondary)]">查看逐张图片分析（{draft.copy.imageAnalysis.length} 张）</summary><ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">{draft.copy.imageAnalysis.map((item, i) => <li key={i}>原图 {i + 1}：{item}</li>)}</ul></details> : <p className="text-xs text-[var(--muted-foreground)]">本次未分析原图画面，文案和信息卡仅依据推文正文生成。</p>}
          {(draft.source.references ?? []).length > 0 && <details><summary className="cursor-pointer text-xs text-[var(--text-secondary)]">参考资料（{draft.source.references.length} 篇，按选题自动检索）</summary><ol className="mt-2 list-inside list-decimal space-y-1 text-sm">{draft.source.references.map((reference) => <li key={reference.url}><a href={reference.url} target="_blank" rel="noreferrer" className="text-[var(--text-secondary)] underline-offset-2 hover:underline">{reference.title}</a></li>)}</ol></details>}
          {draft.source.warnings.map((warning) => <p key={warning} className="text-xs leading-5 text-[var(--muted-foreground)]">{warning}</p>)}
        </section>
        <section className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
          <h2 className="text-sm font-semibold">03 / 编辑笔记</h2>
          {(draft.copy.factChecks ?? []).length > 0 && <div role="note" className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-sm"><p className="font-medium">发布前请核对</p><p className="mt-1 text-xs text-[var(--text-faint)]">这些说法来自 AI 的通用知识，没有素材出处，确认无误或改掉后再发布。</p><ul className="mt-2 list-inside list-disc space-y-1 text-[var(--text-secondary)]">{draft.copy.factChecks.map((item) => <li key={item}>{item}</li>)}</ul></div>}
          {publicationProblems.length > 0 && <div role="status" className="rounded-lg bg-[var(--status-warn-tint)] p-3 text-sm text-[var(--status-warn-text)]"><p>草稿已保留完整内容，请调整以下字段后导出：</p><ul className="mt-2 list-inside list-disc space-y-1">{publicationProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div>}
          <label className="block space-y-2 text-sm">标题 <span className="text-xs text-[var(--text-faint)]">{draft.copy.title.length}/20</span><input maxLength={20} value={draft.copy.title} onChange={(event) => updateCopy('title', event.target.value)} className={inputClass} disabled={busy || exporting} /></label>
          <label className="block space-y-2 text-sm">正文 <span className="text-xs text-[var(--text-faint)]">{draft.copy.body.length}/800 · 导出时附带话题与来源</span><textarea rows={9} maxLength={800} value={draft.copy.body} onChange={(event) => updateCopy('body', event.target.value)} className={`${inputClass} leading-7`} disabled={busy || exporting} /></label>
          <label className="block space-y-2 text-sm">话题<input value={tagsText} maxLength={150} onChange={(event) => { setTagsText(event.target.value); setDraft({ ...draft, copy: { ...draft.copy, tags: event.target.value.split(/\s+/).map((tag) => tag.replace(/^#/, '')).filter(Boolean) } }) }} className={inputClass} disabled={busy || exporting} /><span className="block text-xs text-[var(--text-faint)]">空格分隔，最多 5 个话题。导出时检查长度与格式。</span></label>
        </section>
        <section className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-semibold">04 / 发布参考图</h2><span className="text-xs text-[var(--text-faint)]">已选择 {selectedImages.length} / {draft.source.images.length} 张原图</span></div>
          {draft.source.images.length ? <>
            <div className="flex flex-wrap items-center gap-4 rounded-lg bg-[var(--surface-subtle)] p-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={addWatermark} onChange={(event) => setAddWatermark(event.target.checked)} disabled={busy || exporting} className="accent-[var(--brand-accent)]" />添加原作者水印</label>
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">原作者 X 账号<input value={author} maxLength={51} placeholder="原推文作者用户名" onChange={(event) => setAuthor(event.target.value)} disabled={busy || exporting || !addWatermark} aria-invalid={authorInvalid} className={`${inputClass} min-w-0 max-w-64`} /></label>
            </div>
            {authorInvalid && <p role="alert" className="text-xs text-[var(--status-critical-text)]">请填写有效的原作者 X 用户名，以便添加署名水印。</p>}
            <div className="grid gap-4 sm:grid-cols-2">{draft.source.images.map((image, index) => <div key={image} className="space-y-2">
              <a href={image} target="_blank" rel="noreferrer" className="relative block overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-inset)]">
                <img src={studioImageProxyUrl(image)} alt={`发布参考图 ${index + 1}`} className="aspect-[4/3] w-full object-contain" />
                {addWatermark && <span className="pointer-events-none absolute bottom-3 right-3 max-w-[90%] truncate rounded bg-[var(--primary)] px-2 py-1 text-[10px] text-[var(--primary-foreground)]">来源 X · @{author.trim().replace(/^@/, '') || '原作者'}</span>}
              </a>
              <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]"><input type="checkbox" checked={selectedImages.includes(image)} disabled={busy || exporting} onChange={(event) => setSelectedImages((current) => event.target.checked ? draft.source.images.filter((url) => current.includes(url) || url === image) : current.filter((url) => url !== image))} className="accent-[var(--brand-accent)]" />导出原图 {index + 1}</label>
            </div>)}</div>
            <p className="text-xs leading-5 text-[var(--text-faint)]">可按需选择原图。水印预览为位置示意，导出时保留原图尺寸并添加「来源 X · @原作者」；关闭水印则保留原图文件。水印处理不调用 AI。</p>
          </> : <p className="text-sm text-[var(--text-secondary)]">{draft.source.kind === 'x' ? '原推文没有静态图片，可仅导出文案。' : '这类素材不带配图，可仅导出文案，发布时自行配图。'}</p>}
        </section>
        <section className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-sm font-semibold"><LayoutTemplate className="size-4 text-[var(--brand-accent)]" />05 / 封面与卡片</h2>
            <button type="button" onClick={() => void generateCards()} disabled={busy || exporting || cardsBusy || publicationProblems.length > 0} className={`${buttonClass} border border-[var(--border)] py-2 hover:bg-[var(--surface-subtle)]`}>{cardsBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}{cardsBusy ? '正在整理…' : cards ? '按当前正文重新生成' : '生成封面与卡片'}</button>
          </div>
          {!cards ? <p className="text-sm leading-6 text-[var(--text-secondary)]">按编辑后的正文整理出封面标题和 3-5 张要点卡片，再用模板渲染成 3:4 图片。AI 只整理正文里已有的信息，文字都可以修改。</p> : <>
            <div role="radiogroup" aria-label="卡片模板" className="flex flex-wrap gap-2">
              {studioCardThemeSchema.options.map((theme) => <button key={theme} type="button" role="radio" aria-checked={draft.cardTheme === theme} onClick={() => setDraft({ ...draft, cardTheme: theme })} className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${draft.cardTheme === theme ? 'border-[var(--brand-accent)] text-[var(--foreground)]' : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'}`}><span className="size-3.5 rounded-full border border-black/10" style={{ background: `linear-gradient(135deg, ${cardThemes[theme].background} 50%, ${cardThemes[theme].accent} 50%)` }} />{cardThemes[theme].label}</button>)}
            </div>
            {previews.length > 0 && <div className="flex gap-3 overflow-x-auto pb-1">{previews.map((url, index) => <img key={url} src={url} alt={index === 0 ? '封面预览' : `卡片 ${index} 预览`} className="aspect-[3/4] w-36 shrink-0 rounded-lg border border-[var(--border)] object-cover" />)}</div>}
            {previewError && <p role="alert" className="text-xs text-[var(--status-critical-text)]">{previewError}</p>}
            {cardProblems.length > 0 && <div role="status" className="rounded-lg bg-[var(--status-warn-tint)] p-3 text-sm text-[var(--status-warn-text)]"><p>导出前请调整：</p><ul className="mt-2 list-inside list-disc space-y-1">{cardProblems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div>}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-2 text-sm">封面标题 <span className="text-xs text-[var(--text-faint)]">{cards.cover.title.length}/24</span><input value={cards.cover.title} onChange={(event) => updateCards((current) => ({ ...current, cover: { ...current.cover, title: event.target.value } }))} className={inputClass} disabled={exporting} /></label>
              <label className="block space-y-2 text-sm">封面副标题 <span className="text-xs text-[var(--text-faint)]">选填 · {cards.cover.subtitle.length}/40</span><input value={cards.cover.subtitle} onChange={(event) => updateCards((current) => ({ ...current, cover: { ...current.cover, subtitle: event.target.value } }))} className={inputClass} disabled={exporting} /></label>
            </div>
            <div className="space-y-1.5 text-sm"><span>封面配图 <span className="text-xs text-[var(--text-faint)]">选填</span></span><CardImagePicker label="封面" value={cards.cover.image} candidates={imageCandidates} disabled={exporting} onChange={(image) => updateCards((current) => ({ ...current, cover: { ...current.cover, image } }))} /></div>
            <ol className="space-y-3">{cards.cards.map((card, index) => <li key={index} className="space-y-2 rounded-lg bg-[var(--surface-subtle)] p-3">
              <div className="flex items-center gap-2"><span className="text-xs text-[var(--brand-accent)]">卡片 {index + 1}</span><input aria-label={`卡片 ${index + 1} 小标题`} value={card.heading} onChange={(event) => updateCard(index, { heading: event.target.value })} className={`${inputClass} py-1.5`} disabled={exporting} />
                {cards.cards.length > 2 && <button type="button" aria-label={`删除卡片 ${index + 1}`} onClick={() => updateCards((current) => ({ ...current, cards: current.cards.filter((_, i) => i !== index) }))} disabled={exporting} className="rounded-lg p-2 text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--status-critical-text)]"><Trash2 className="size-3.5" /></button>}</div>
              <textarea aria-label={`卡片 ${index + 1} 要点`} rows={Math.max(2, card.points.length)} value={card.points.join('\n')} onChange={(event) => updateCard(index, { points: event.target.value.split('\n') })} className={`${inputClass} leading-6`} disabled={exporting} />
              <CardImagePicker label={`卡片 ${index + 1}`} value={card.image} candidates={imageCandidates} disabled={exporting} onChange={(image) => updateCard(index, { image })} />
            </li>)}</ol>
            <div className="flex flex-wrap items-center justify-between gap-3">
              {cards.cards.length < 6 ? <button type="button" onClick={() => updateCards((current) => ({ ...current, cards: [...current.cards, { heading: '新卡片', points: ['要点'], image: null }] }))} disabled={exporting} className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--foreground)]"><Plus className="size-3.5" />添加卡片</button> : <span />}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeCards} onChange={(event) => setIncludeCards(event.target.checked)} disabled={exporting} className="accent-[var(--brand-accent)]" />导出时包含封面与卡片</label>
            </div>
            <p className="text-xs leading-5 text-[var(--text-faint)]">每行一条要点，每张卡片 1-5 条。每张卡片和封面都可以加一张配图：素材自带的图片或上传的截图（最大 5 MB）。修改正文后可以重新生成，会覆盖当前卡片文字和配图。</p>
          </>}
        </section>
        <footer className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5"><div className="flex flex-wrap gap-3">
          <button type="button" onClick={exportBundle} disabled={busy || exporting || publicationProblems.length > 0 || authorInvalid || cardProblems.length > 0} className={`${buttonClass} bg-[var(--primary)] text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]`}>{exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}{exporting ? '正在导出…' : '导出发布包 ZIP'}</button>
          <button type="button" onClick={copyText} disabled={busy || exporting || publicationProblems.length > 0} className={`${buttonClass} border border-[var(--border)] hover:bg-[var(--surface-subtle)]`}>复制文案</button>
          <a href="https://creator.xiaohongshu.com/publish/publish" target="_blank" rel="noreferrer" className={`${buttonClass} border border-[var(--border)] hover:bg-[var(--surface-subtle)]`}>前往小红书发布 <ArrowUpRight className="size-4" /></a>
        </div><p className="mt-4 text-xs leading-5 text-[var(--muted-foreground)]">发布包包含文案、所选参考图、可编辑草稿和来源说明。按需上传参考图并粘贴文案后，在平台确认发布；当前未接入自动发布。导出或复制文案时会记录到「发布追踪」，导入笔记列表后按标题自动关联发布后的数据。</p></footer>
      </div>}
    </div>
    <DraftBoxDialog open={draftBoxOpen} currentId={draft?.id ?? null} onClose={() => setDraftBoxOpen(false)} onOpen={(id) => void openFromDraftBox(id)} onDeleted={(id) => { if (id === draft?.id) reset('已删除当前草稿') }} />
  </div>
}
