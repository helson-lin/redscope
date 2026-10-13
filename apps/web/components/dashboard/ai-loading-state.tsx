'use client'

import { useEffect, useState } from 'react'
import styles from './ai-loading-state.module.css'

const waveDelays = Array.from({ length: 9 }, (_, index) => {
  const row = Math.floor(index / 3)
  const column = index % 3
  return (column + Math.abs(row - 1)) * 90
})

function formatElapsed(elapsedMs: number) {
  const tenths = Math.floor(elapsedMs / 100)
  const minutes = Math.floor(tenths / 600)
  const seconds = ((tenths % 600) / 10).toFixed(1)
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`
}

export function AiLoadingState({ label }: { label: string }) {
  const [elapsedMs, setElapsedMs] = useState(0)

  useEffect(() => {
    const startedAt = performance.now()
    const timer = window.setInterval(() => setElapsedMs(performance.now() - startedAt), 100)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className={styles.root} role="status" aria-live="polite">
      <span className={styles.grid} aria-hidden="true">
        {waveDelays.map((delay, index) => (
          <span key={index} className={styles.cell} style={{ animationDelay: `${delay}ms` }} />
        ))}
      </span>
      <span className={styles.label}>{label}</span>
      <span className={styles.elapsed} aria-hidden="true">{formatElapsed(elapsedMs)}</span>
    </div>
  )
}
