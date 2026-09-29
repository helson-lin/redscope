'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { XhsConnection, XhsSyncRun } from '@redscope/contracts'
import { fetchXhsConnection } from '@/lib/import-api'

const pollIntervalMs = 3_000

const latestRunId = (connection: XhsConnection | null) => Number(connection?.recentRuns[0]?.id ?? 0)

// 同步在服务端后台执行：触发接口立刻返回，这里轮询到一条比触发前更新、且已结束的记录。
export function useXhsConnection() {
  const [connection, setConnection] = useState<XhsConnection | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    try {
      const next = await fetchXhsConnection()
      if (mounted.current) { setConnection(next); setError('') }
      return next
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : '无法获取同步状态')
      return null
    } finally {
      if (mounted.current) setLoaded(true)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void refresh()
    return () => { mounted.current = false }
  }, [refresh])

  const running = connection?.recentRuns[0]?.status === 'running'

  // 页面打开时如果已有同步在跑（比如定时任务），也持续刷新直到结束
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => void refresh(), pollIntervalMs)
    return () => clearInterval(timer)
  }, [running, refresh])

  const runAndWait = useCallback(async (trigger: () => Promise<unknown>): Promise<XhsSyncRun | null> => {
    const before = latestRunId(connection)
    await trigger()
    for (let attempt = 0; attempt < 200 && mounted.current; attempt += 1) {
      const next = await refresh()
      const run = next?.recentRuns[0]
      if (run && Number(run.id) > before && run.status !== 'running') return run
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs))
    }
    return null
  }, [connection, refresh])

  return { connection, loaded, error, refresh, runAndWait, setConnection }
}
