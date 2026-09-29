'use client'

import { useRouter } from 'next/navigation'
import { ImportWorkspace } from '@/components/dashboard/import-workspace'
import { useDashboard } from '@/lib/dashboard/dashboard-context'

export default function ImportPage() {
  const router = useRouter()
  const {
    draft,
    phase,
    parsing,
    saving,
    error,
    activeSheet,
    contentData,
    selectedNoteItemId,
    setSelectedNoteItemId,
    setActiveSheet,
    resetImport,
    commitImport,
    chooseFile,
    handleSynced,
  } = useDashboard()

  return (
    <ImportWorkspace
      draft={draft}
      phase={phase}
      parsing={parsing}
      saving={saving}
      error={error}
      activeSheet={activeSheet}
      contentItems={contentData?.contentItems ?? []}
      selectedSourceItemId={selectedNoteItemId}
      onSelectSourceItemId={setSelectedNoteItemId}
      onChoose={chooseFile}
      onSheetChange={setActiveSheet}
      onReset={resetImport}
      onCommit={commitImport}
      onOpenDashboard={() => router.push(draft?.source === 'xiaohongshu-note-list' ? '/content' : '/overview')}
      onSynced={handleSynced}
    />
  )
}
