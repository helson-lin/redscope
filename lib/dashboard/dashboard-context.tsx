'use client'

import { createContext, useContext } from 'react'
import type { ContentItem, XhsImportResult } from '@/lib/xhs-import'
import type { ToastInput } from '@/components/motion/animated-toast-stack'
import type { XhsSyncRun } from '@redscope/contracts'

// 每个菜单模块现在是独立路由（见 app/(dashboard)），但导入草稿、账号数据、内容数据等
// 需要跨路由共享。这些状态提升到 app/(dashboard)/layout.tsx（布局在同一分组的路由间不会重新挂载），
// 再通过这个 context 下发给各个 page，页面切换时数据不丢、也不需要重新请求。
export type DashboardContextValue = {
  accountData: XhsImportResult | null
  contentData: XhsImportResult | null
  imported: XhsImportResult | null
  draft: XhsImportResult | null
  phase: 'empty' | 'review' | 'done'
  parsing: boolean
  saving: boolean
  error: string
  activeSheet: number
  selectedNoteItemId: string
  setActiveSheet: (index: number) => void
  setSelectedNoteItemId: (id: string) => void
  chooseFile: () => void
  resetImport: () => void
  commitImport: () => void
  handleSynced: (run: XhsSyncRun) => void
  handleContentUpdated: (item: ContentItem) => void
  showToast: (input: ToastInput) => void
}

export const DashboardContext = createContext<DashboardContextValue | null>(null)

export function useDashboard() {
  const ctx = useContext(DashboardContext)
  if (!ctx) throw new Error('useDashboard 必须在 app/(dashboard)/layout.tsx 提供的 DashboardContext 内使用')
  return ctx
}
