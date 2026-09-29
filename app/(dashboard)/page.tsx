'use client'

import { useRouter } from 'next/navigation'
import { AiChatWorkspace } from '@/components/dashboard/ai-chat-workspace'
import { useDashboard } from '@/lib/dashboard/dashboard-context'

export default function AiAssistantPage() {
  const router = useRouter()
  const { accountData, contentData } = useDashboard()
  return <AiChatWorkspace accountData={accountData} contentData={contentData} onImport={() => router.push('/import')} />
}
