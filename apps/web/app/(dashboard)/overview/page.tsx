'use client'

import { useRouter } from 'next/navigation'
import { Overview } from '@/components/dashboard/overview'
import { useDashboard } from '@/lib/dashboard/dashboard-context'

export default function OverviewPage() {
  const router = useRouter()
  const { accountData, contentData } = useDashboard()
  return <Overview data={accountData} content={contentData} onImport={() => router.push('/import')} />
}
