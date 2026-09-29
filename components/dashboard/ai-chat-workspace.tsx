'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  ArrowUp,
  BarChart3,
  Check,
  Copy,
  FileVideo2,
  History,
  Lightbulb,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import type { ContentItem, XhsImportResult } from '@/lib/xhs-import'
import { streamAccountAssistant, type AccountChatMessage } from '@/lib/import-api'
import { AiLoadingState } from './ai-loading-state'
import { AssistantMarkdown } from './assistant-markdown'
import styles from './ai-chat-workspace.module.css'

type ChatMessage = AccountChatMessage & { id: string }

type ChatSession = {
  id: string
  title: string
  messages: ChatMessage[]
  selectedIds: string[]
  updatedAt: number
}

const sessionStorageKey = 'redscope-ai-chat-sessions-v1'

function sessionTitle(content: string) {
  const normalized = content.replace(/\s+/g, ' ').trim()
  return normalized.length > 28 ? `${normalized.slice(0, 28)}…` : normalized
}

function sessionTime(value: number) {
  const date = new Date(value)
  const today = new Date()
  const sameDay = date.toDateString() === today.toDateString()
  return date.toLocaleString('zh-CN', sameDay
    ? { hour: '2-digit', minute: '2-digit', hour12: false }
    : { month: '2-digit', day: '2-digit' })
}

function createClientId() {
  const webCrypto = globalThis.crypto
  if (typeof webCrypto?.randomUUID === 'function') return webCrypto.randomUUID()

  if (typeof webCrypto?.getRandomValues === 'function') {
    const bytes = webCrypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}

async function copyText(content: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(content)
      return true
    }
  } catch {
    // Fall through for browsers that block the async clipboard API.
  }

  const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const textArea = document.createElement('textarea')
  textArea.value = content
  textArea.setAttribute('readonly', '')
  textArea.style.position = 'fixed'
  textArea.style.opacity = '0'
  document.body.appendChild(textArea)
  textArea.select()

  try {
    return document.execCommand('copy')
  } finally {
    textArea.remove()
    activeElement?.focus({ preventScroll: true })
  }
}

function AssistantCopyButton({ content }: { content: string }) {
  const [copied, setCopied] = useState(false)
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shouldReduceMotion = useReducedMotion()

  useEffect(() => () => {
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current)
  }, [])

  const handleCopy = async () => {
    if (!await copyText(content)) return

    setCopied(true)
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current)
    resetTimerRef.current = setTimeout(() => setCopied(false), 1800)
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={copied ? '对话内容已复制' : '复制对话内容'}
      className="pointer-events-none mt-1.5 inline-flex h-7 min-w-[4.75rem] items-center justify-center overflow-hidden rounded-md px-2 text-xs text-[var(--muted-foreground)] opacity-0 transition-[background-color,color,opacity] hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)] focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/20 group-hover/message:pointer-events-auto group-hover/message:opacity-100 group-focus-within/message:pointer-events-auto group-focus-within/message:opacity-100"
    >
      <AnimatePresence initial={false} mode="wait">
        <motion.span
          key={copied ? 'copied' : 'copy'}
          aria-hidden="true"
          initial={{ opacity: 0, transform: shouldReduceMotion ? 'none' : 'translateY(35%)' }}
          animate={{ opacity: 1, transform: 'translateY(0)' }}
          exit={{ opacity: 0, transform: shouldReduceMotion ? 'none' : 'translateY(-35%)' }}
          transition={{ duration: 0.12, ease: [0.23, 1, 0.32, 1] }}
          className="flex items-center gap-1"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          <span>{copied ? '复制完毕' : '复制'}</span>
        </motion.span>
      </AnimatePresence>
      <span className="sr-only" aria-live="polite">{copied ? '复制完毕' : ''}</span>
    </button>
  )
}

function isChatSession(value: unknown): value is ChatSession {
  if (!value || typeof value !== 'object') return false
  const session = value as Partial<ChatSession>
  return typeof session.id === 'string'
    && typeof session.title === 'string'
    && typeof session.updatedAt === 'number'
    && Array.isArray(session.selectedIds)
    && session.selectedIds.every((id) => typeof id === 'string')
    && Array.isArray(session.messages)
    && session.messages.every((message) => message
      && typeof message.id === 'string'
      && (message.role === 'user' || message.role === 'assistant')
      && typeof message.content === 'string')
}

const promptSuggestions = [
  {
    icon: BarChart3,
    label: '复盘账号表现',
    prompt: '结合当前账号近 30 天的数据，先给我一个简洁的表现复盘，并指出最值得关注的 3 个信号。',
  },
  {
    icon: Lightbulb,
    label: '规划下周选题',
    prompt: '结合已经发布的视频表现，为下周给出 3 个值得测试的选题方向，并说明每个方向的数据依据。',
  },
  {
    icon: Sparkles,
    label: '寻找可复用信号',
    prompt: '找出近期视频中最值得复用的内容信号，区分标题、选题和内容类型来说明。',
  },
]

function VideoPicker({
  items,
  selectedIds,
  onSelectedIdsChange,
  onClose,
  onImport,
}: {
  items: ContentItem[]
  selectedIds: string[]
  onSelectedIdsChange: (ids: string[]) => void
  onClose: () => void
  onImport: () => void
}) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return items
      .filter((item) => !normalized || item.title.toLowerCase().includes(normalized))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  }, [items, query])

  const toggle = (id: string) => {
    if (selectedIds.includes(id)) {
      onSelectedIdsChange(selectedIds.filter((selectedId) => selectedId !== id))
      return
    }
    if (selectedIds.length < 3) onSelectedIdsChange([...selectedIds, id])
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.99 }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}
      className="absolute inset-x-0 bottom-[calc(100%+10px)] z-30 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--card)] shadow-[0_18px_60px_rgba(0, 0, 0,.15)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--surface-inset)] px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-[var(--foreground)]">选择要分析的视频</p>
          <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">最多选择 3 条，AI 会优先对比所选内容</p>
        </div>
        <button type="button" onClick={onClose} aria-label="关闭视频选择" className="rounded-lg p-1.5 text-[var(--text-faint)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/25"><X className="size-4" /></button>
      </div>
      {items.length ? (
        <>
          <div className="border-b border-[var(--surface-inset)] p-3">
            <label className="flex h-9 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 text-[var(--text-faint)] focus-within:border-[var(--border-strong)] focus-within:bg-[var(--card)]">
              <Search className="size-3.5" />
              <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索视频标题" className="min-w-0 flex-1 bg-transparent text-sm text-[var(--foreground)] outline-none placeholder:text-[var(--text-faint)]" />
            </label>
          </div>
          <div className="max-h-64 overflow-y-auto p-2">
            {filtered.length ? filtered.map((item) => {
              const selected = selectedIds.includes(item.id)
              const disabled = !selected && selectedIds.length >= 3
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggle(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/20 ${selected ? 'bg-[var(--surface-inset)]' : 'hover:bg-[var(--surface-subtle)]'} ${disabled ? 'cursor-not-allowed opacity-45' : ''}`}
                >
                  <span className={`flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors ${selected ? 'border-[var(--brand-accent)] bg-[var(--brand-accent)] text-white' : 'border-[var(--border-strong)] bg-[var(--card)] text-transparent'}`}>
                    <Check className="size-2.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--foreground)]">{item.title}</span>
                </button>
              )
            }) : <p className="px-3 py-8 text-center text-xs text-[var(--muted-foreground)]">没有匹配的视频</p>}
          </div>
          <div className="flex items-center justify-between border-t border-[var(--surface-inset)] px-4 py-3">
            <span className="text-xs tabular-nums text-[var(--muted-foreground)]">已选择 {selectedIds.length}/3</span>
            <button type="button" onClick={onClose} className="rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--foreground)]/25">完成</button>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center px-6 py-9 text-center">
          <span className="flex size-9 items-center justify-center rounded-xl bg-[var(--surface-inset)] text-[var(--text-faint)]"><FileVideo2 className="size-4" /></span>
          <p className="mt-3 text-sm font-medium text-[var(--text-body)]">还没有可选择的视频</p>
          <p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">导入笔记列表数据后，可以选择视频进行针对性分析。</p>
          <button type="button" onClick={onImport} className="mt-4 rounded-lg border border-[var(--border-strong)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]">去导入数据</button>
        </div>
      )}
    </motion.div>
  )
}

function PromptBar({
  value,
  onValueChange,
  onSubmit,
  sending,
  items,
  selectedIds,
  onSelectedIdsChange,
  onImport,
}: {
  value: string
  onValueChange: (value: string) => void
  onSubmit: () => void
  sending: boolean
  items: ContentItem[]
  selectedIds: string[]
  onSelectedIdsChange: (ids: string[]) => void
  onImport: () => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const selectedItems = items.filter((item) => selectedIds.includes(item.id))

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = '0px'
    textarea.style.height = `${Math.min(textarea.scrollHeight, 132)}px`
  }, [value])

  const handleValueChange = (nextValue: string) => {
    if (/(^|\s)\/$/.test(nextValue)) {
      onValueChange(nextValue.slice(0, -1))
      setPickerOpen(true)
      return
    }
    onValueChange(nextValue)
  }

  return (
    <div className="relative w-full">
      <AnimatePresence>
        {pickerOpen && <VideoPicker items={items} selectedIds={selectedIds} onSelectedIdsChange={onSelectedIdsChange} onClose={() => setPickerOpen(false)} onImport={() => { setPickerOpen(false); onImport() }} />}
      </AnimatePresence>
      <div className="rounded-[20px] border border-[var(--border-strong)] bg-[var(--card)] p-2 shadow-[0_10px_30px_rgba(0,0,0,.08),0_2px_8px_rgba(0,0,0,.04)] transition-[border-color,box-shadow] focus-within:border-[var(--border-strong)] focus-within:shadow-[0_14px_38px_rgba(0,0,0,.12),0_2px_6px_rgba(0,0,0,.05)]">
        {selectedItems.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-1.5 pt-1">
            {selectedItems.map((item) => (
              <span key={item.id} className="flex max-w-[240px] items-center gap-1.5 rounded-lg bg-[var(--surface-inset)] py-1 pl-2 pr-1 text-xs text-[var(--text-secondary)]">
                <FileVideo2 className="size-3 shrink-0 text-[var(--brand-accent)]" />
                <span className="truncate">{item.title}</span>
                <button type="button" onClick={() => onSelectedIdsChange(selectedIds.filter((id) => id !== item.id))} aria-label={`移除${item.title}`} className="rounded p-0.5 text-[var(--text-faint)] hover:bg-[var(--card)] hover:text-[var(--text-body)]"><X className="size-3" /></button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(event) => handleValueChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              onSubmit()
            }
          }}
          placeholder={selectedItems.length ? '针对所选视频提问…' : '直接提问、粘贴网页链接，或输入 / 选择视频…'}
          className="block min-h-12 w-full resize-none overflow-y-auto bg-transparent px-3 py-3 text-base leading-6 tracking-[0.005em] text-[var(--foreground)] outline-none placeholder:text-[var(--text-faint)]"
        />
        <div className="flex items-center justify-between gap-3 px-1 pb-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <button type="button" onClick={() => setPickerOpen((open) => !open)} aria-expanded={pickerOpen} className={`flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/20 ${pickerOpen || selectedIds.length ? 'bg-[var(--surface-inset)] font-medium text-[var(--text-body)]' : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-inset)]'}`}>
              <Plus className="size-3.5" />
              <span>选择视频</span>
              {selectedIds.length > 0 && <span className="flex size-4 items-center justify-center rounded-full bg-[var(--brand-accent-strong)] text-[10px] text-white">{selectedIds.length}</span>}
              <kbd className="ml-0.5 rounded border border-[var(--border-faint)] bg-[var(--card)]/65 px-1 py-0.5 text-[10px] font-normal leading-none text-[var(--muted-foreground)]">/</kbd>
            </button>
            <span className="hidden text-xs tabular-nums text-[var(--muted-foreground)] sm:inline">{items.length ? `已连接 ${items.length} 条内容数据` : '暂未连接内容数据'}</span>
          </div>
          <button
            type="button"
            onClick={onSubmit}
            disabled={!value.trim() || sending}
            aria-label="发送消息"
            className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[var(--foreground)] text-white transition-[transform,background-color,opacity] hover:bg-[var(--primary-hover)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--foreground)]/25"
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
      </div>
      <p className="mt-2 text-center text-[11px] text-[var(--muted-foreground)]">AI 可能出错，重要决策请结合原始数据核对</p>
    </div>
  )
}

function SessionHistory({
  sessions,
  activeSessionId,
  disabled,
  onSelect,
}: {
  sessions: ChatSession[]
  activeSessionId: string | null
  disabled: boolean
  onSelect: (session: ChatSession) => void
}) {
  const [open, setOpen] = useState(false)
  const sortedSessions = useMemo(() => [...sessions].sort((a, b) => b.updatedAt - a.updatedAt), [sessions])

  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/20"
      >
        <History className="size-3.5" />
        <span>会话记录</span>
        {sessions.length > 0 && <span className="flex min-w-4 items-center justify-center rounded-full bg-[var(--border-strong)] px-1 text-[10px] tabular-nums text-[var(--muted-foreground)]">{sessions.length}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.99 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false) }}
            className="absolute right-0 top-[calc(100%+8px)] z-40 w-[min(300px,calc(100vw-3rem))] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--card)] shadow-[0_16px_48px_rgba(0, 0, 0,.14)]"
          >
            <div className="border-b border-[var(--surface-inset)] px-3.5 py-2.5">
              <p className="text-sm font-semibold text-[var(--foreground)]">历史会话</p>
            </div>
            {sortedSessions.length ? (
              <div className="max-h-64 overflow-y-auto p-1.5">
                {sortedSessions.map((session) => {
                  const active = session.id === activeSessionId
                  return (
                    <button
                      key={session.id}
                      type="button"
                      onClick={() => { onSelect(session); setOpen(false) }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/20 ${active ? 'bg-[var(--surface-inset)]' : 'hover:bg-[var(--surface-subtle)]'}`}
                    >
                      <span className={`size-1.5 shrink-0 rounded-full ${active ? 'bg-[var(--brand-accent)]' : 'bg-[var(--border-strong)]'}`} />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text-body)]">{session.title}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-[var(--muted-foreground)]">{sessionTime(session.updatedAt)}</span>
                    </button>
                  )
                })}
              </div>
            ) : <p className="px-4 py-7 text-center text-xs text-[var(--muted-foreground)]">暂无历史会话</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export function AiChatWorkspace({
  accountData,
  contentData,
  onImport,
}: {
  accountData: XhsImportResult | null
  contentData: XhsImportResult | null
  onImport: () => void
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const [streamingContent, setStreamingContent] = useState('')
  const [loadingLabel, setLoadingLabel] = useState('正在生成回复')
  const [error, setError] = useState('')
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [sessionsReady, setSessionsReady] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const shouldAutoScrollRef = useRef(true)
  const shouldReduceMotion = useReducedMotion()
  const items = contentData?.contentItems ?? []
  const hasData = Boolean(accountData || items.length)

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(sessionStorageKey) ?? '[]') as unknown
      const restored = Array.isArray(stored) ? stored.filter(isChatSession).sort((a, b) => b.updatedAt - a.updatedAt) : []
      setSessions(restored)
      if (restored[0]) {
        setActiveSessionId(restored[0].id)
        setMessages(restored[0].messages)
        setSelectedIds(restored[0].selectedIds)
      }
    } catch {
      localStorage.removeItem(sessionStorageKey)
    } finally {
      setSessionsReady(true)
    }
  }, [])

  useEffect(() => {
    if (!sessionsReady) return
    localStorage.setItem(sessionStorageKey, JSON.stringify(sessions.slice(0, 20)))
  }, [sessions, sessionsReady])

  useEffect(() => {
    if (!sessionsReady || !activeSessionId) return
    setSessions((current) => current.map((session) => session.id === activeSessionId
      ? { ...session, messages, selectedIds, updatedAt: Date.now() }
      : session))
  }, [activeSessionId, messages, selectedIds, sessionsReady])

  useEffect(() => {
    if (!contentData) return
    setSelectedIds((current) => current.filter((id) => items.some((item) => item.id === id)))
  }, [contentData, items])

  useEffect(() => {
    if (shouldAutoScrollRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, sending, streamingContent])

  const complete = async (history: ChatMessage[]) => {
    setError('')
    setStreamingContent('')
    shouldAutoScrollRef.current = true
    setLoadingLabel(selectedIds.length
      ? `正在分析 ${selectedIds.length} 条视频`
      : accountData ? '正在分析账号数据' : items.length ? '正在分析内容数据' : '正在生成回复')
    setSending(true)
    try {
      const response = await streamAccountAssistant({
        messages: history.slice(-10).map(({ role, content: messageContent }) => ({ role, content: messageContent })),
        accountMetrics: accountData?.metrics as Record<string, number> | undefined,
        contentItems: items,
        selectedItemIds: selectedIds,
      }, (delta) => setStreamingContent((current) => current + delta))
      setMessages((current) => [...current, { id: createClientId(), role: 'assistant', content: response }])
      setStreamingContent('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '暂时无法连接 AI，请稍后重试。')
    } finally {
      setSending(false)
    }
  }

  const send = async (preset?: string) => {
    const content = (preset ?? input).trim()
    if (!content || sending) return
    const userMessage: ChatMessage = { id: createClientId(), role: 'user', content }
    const nextMessages = [...messages, userMessage]
    if (!activeSessionId) {
      const id = createClientId()
      setActiveSessionId(id)
      setSessions((current) => [{ id, title: sessionTitle(content), messages: nextMessages, selectedIds, updatedAt: Date.now() }, ...current].slice(0, 20))
    }
    setMessages(nextMessages)
    setInput('')
    await complete(nextMessages)
  }

  const startNewSession = () => {
    if (sending) return
    setActiveSessionId(null)
    setMessages([])
    setInput('')
    setError('')
    setStreamingContent('')
    setSelectedIds([])
  }

  const selectSession = (session: ChatSession) => {
    if (sending) return
    setActiveSessionId(session.id)
    setMessages(session.messages)
    setSelectedIds(session.selectedIds)
    setInput('')
    setError('')
    setStreamingContent('')
  }

  if (!messages.length) {
    return (
      <div className={`${styles.scrollArea} h-full w-full overflow-y-auto`}>
        <motion.div initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }} className="relative mx-auto flex min-h-full w-full max-w-5xl flex-col items-center justify-center px-4 py-[clamp(2rem,8vh,6rem)] sm:px-6">
        <div className="absolute inset-x-0 top-4 z-20 mx-auto flex w-full max-w-[808px] justify-end px-4 sm:top-5 sm:px-6">
          <SessionHistory sessions={sessions} activeSessionId={activeSessionId} disabled={sending} onSelect={selectSession} />
        </div>
        <div className="mb-7 flex flex-col items-center text-center">
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.025em] text-[var(--foreground)] sm:text-[2rem]">今天想从哪条内容开始？</h1>
          <p className="mt-2 max-w-md text-sm leading-6 tracking-[0.005em] text-[var(--muted-foreground)]">选择视频做针对性分析，或直接聊账号表现、选题与下一步行动。</p>
          <div className="mt-4 flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs tabular-nums text-[var(--muted-foreground)]">
            <span className={`size-1.5 rounded-full ${hasData ? 'bg-[var(--status-good-text)]' : 'bg-[var(--border-strong)]'}`} />
            {hasData ? `已连接${accountData ? '账号数据' : ''}${accountData && items.length ? '与' : ''}${items.length ? `${items.length} 条视频` : ''}` : '可直接讨论选题，导入数据后可进行账号分析'}
          </div>
        </div>

        <div className="w-full max-w-[760px]">
          <PromptBar value={input} onValueChange={setInput} onSubmit={() => void send()} sending={sending} items={items} selectedIds={selectedIds} onSelectedIdsChange={setSelectedIds} onImport={onImport} />
          <div className="mt-6 grid gap-2 sm:grid-cols-3">
            {promptSuggestions.map(({ icon: Icon, label, prompt }, index) => (
              <motion.button
                key={label}
                type="button"
                onClick={() => void send(prompt)}
                initial={shouldReduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: shouldReduceMotion ? 0 : 0.08 + index * 0.05 }}
                className="group flex min-h-16 items-start gap-2.5 rounded-xl border border-transparent px-3 py-3 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/20"
              >
                <Icon className="mt-0.5 size-3.5 shrink-0 text-[var(--text-faint)] transition-colors group-hover:text-[var(--brand-accent)]" />
                <span><span className="block text-sm font-medium text-[var(--foreground)]">{label}</span><span className="mt-1 block text-xs leading-[1.5] text-[var(--muted-foreground)]">{prompt.replace(/[。，]/g, '，').slice(0, 27)}…</span></span>
              </motion.button>
            ))}
          </div>
        </div>
        </motion.div>
      </div>
    )
  }

  return (
    <div className="flex h-full w-full min-h-0 flex-col">
      <div className="relative mx-auto flex w-full max-w-[808px] shrink-0 items-center justify-end gap-1 px-4 pb-1 pt-4 sm:px-6 sm:pt-5">
        <SessionHistory sessions={sessions} activeSessionId={activeSessionId} disabled={sending} onSelect={selectSession} />
        <button type="button" onClick={startNewSession} disabled={sending} className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--text-body)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent)]/20">
          <Plus className="size-3.5" />
          <span>新对话</span>
        </button>
      </div>

      <div ref={scrollRef} onScroll={() => {
        const element = scrollRef.current
        if (element) shouldAutoScrollRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
      }} className={`${styles.scrollArea} min-h-0 flex-1 overflow-y-auto overscroll-contain pb-0 pt-6`}>
        <div className="mx-auto w-full max-w-[808px] space-y-6 px-4 sm:px-6">
          {messages.map((message) => message.role === 'user' ? (
            <div key={message.id} className="flex justify-end">
              <div className="max-w-[82%] rounded-2xl rounded-br-md bg-[var(--border)] px-4 py-2.5 text-base leading-[1.65] tracking-[0.005em] text-[var(--foreground)]">{message.content}</div>
            </div>
          ) : (
            <motion.div key={message.id} initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              <div className="group/message min-w-0 flex-1">
                <AssistantMarkdown content={message.content} />
                <AssistantCopyButton content={message.content} />
              </div>
            </motion.div>
          ))}
          {(sending || streamingContent) && (
            <div>
              {streamingContent
                ? <div className="min-w-0 flex-1"><AssistantMarkdown content={streamingContent} streaming={sending} /></div>
                : <AiLoadingState label={loadingLabel} />}
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-[var(--status-critical-border)] bg-[var(--brand-accent-tint)] px-3 py-2.5 text-xs text-[var(--brand-accent-strong)]">
              {error}
              <button type="button" onClick={() => void complete(messages)} className="ml-2 font-semibold underline underline-offset-2">重试</button>
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-[808px] shrink-0 px-4 pb-4 pt-3 sm:px-6 sm:pb-6">
        <PromptBar value={input} onValueChange={setInput} onSubmit={() => void send()} sending={sending} items={items} selectedIds={selectedIds} onSelectedIdsChange={setSelectedIds} onImport={onImport} />
      </div>
    </div>
  )
}
