'use client'

import { useRouter } from 'next/navigation'
import { ImportHistory } from '@/components/dashboard/import-history'

export default function HistoryPage() {
  const router = useRouter()
  return <ImportHistory onImport={() => router.push('/import')} />
}
