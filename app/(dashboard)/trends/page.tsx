'use client'

import { useRouter } from 'next/navigation'
import { TrendAnalysis } from '@/components/dashboard/trend-analysis'
import { useDashboard } from '@/lib/dashboard/dashboard-context'

export default function TrendsPage() {
  const router = useRouter()
  const { accountData, contentData } = useDashboard()
  return <TrendAnalysis data={accountData} content={contentData} onImport={() => router.push('/import')} />
}
