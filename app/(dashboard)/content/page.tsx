'use client'

import { useRouter } from 'next/navigation'
import { ContentOverview } from '@/components/dashboard/content-overview'
import { useDashboard } from '@/lib/dashboard/dashboard-context'

export default function ContentPage() {
  const router = useRouter()
  const { contentData, handleContentUpdated } = useDashboard()
  return <ContentOverview data={contentData} onImport={() => router.push('/import')} onContentUpdated={handleContentUpdated} />
}
