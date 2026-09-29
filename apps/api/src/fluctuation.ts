import type { ContentItemSnapshot, XhsImportResult } from '@redscope/contracts'
import { getAppSettings, getContentItemTimeline } from './db.ts'

// 每次导入笔记列表后，把每篇笔记这次的快照和上一次快照比较，涨跌幅超过设置里的阈值就推送一次。
// 只看「上一次导入 → 这一次导入」两点之间的变化，不做多点异常检测——够用且好懂。
const trackedMetrics = ['views', 'likes', 'comments', 'favorites', 'shares', 'followersGained'] as const
type TrackedMetric = (typeof trackedMetrics)[number]

const metricLabels: Record<TrackedMetric, string> = {
  views: '观看量',
  likes: '点赞数',
  comments: '评论数',
  favorites: '收藏数',
  shares: '转发数',
  followersGained: '涨粉数',
}

export async function sendBarkNotification(webhookUrl: string, title: string, body: string) {
  const base = webhookUrl.replace(/\/+$/, '')
  const endpoint = `${base}/${encodeURIComponent(title)}/${encodeURIComponent(body)}`
  const response = await fetch(endpoint, { method: 'GET', signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`Bark 推送失败（HTTP ${response.status}）`)
}

function formatChange(before: number, after: number) {
  const percent = ((after - before) / before) * 100
  const sign = percent > 0 ? '+' : ''
  return `${sign}${percent.toFixed(0)}%`
}

// 设置页「发送测试通知」按钮用，直接抛错让路由层把失败原因返回给前端。
export function sendTestBarkNotification(webhookUrl: string) {
  return sendBarkNotification(webhookUrl, 'RedScope 测试通知', '这是一条测试推送，收到即表示 Webhook 配置正确。')
}

// 在 persistImport 成功后异步调用，失败只打日志，不影响导入本身。
export async function checkContentFluctuations(data: XhsImportResult) {
  if (data.source !== 'xiaohongshu-note-list' || !data.contentItems.length) return

  const settings = await getAppSettings()
  if (!settings.webhookEnabled || !settings.webhookUrl) return
  const threshold = settings.fluctuationThresholdPercent

  for (const item of data.contentItems) {
    let timeline: ContentItemSnapshot[]
    try {
      timeline = await getContentItemTimeline(item.id)
    } catch (error) {
      console.error('读取笔记历史快照失败', item.id, error)
      continue
    }
    if (timeline.length < 2) continue
    const previous = timeline[timeline.length - 2]
    const current = timeline[timeline.length - 1]

    for (const metric of trackedMetrics) {
      const before = previous[metric]
      const after = current[metric]
      if (!(before > 0)) continue
      const changePercent = Math.abs(((after - before) / before) * 100)
      if (changePercent < threshold) continue

      const title = '数据波动提醒'
      const body = `${item.title} 的${metricLabels[metric]}从 ${before} 变为 ${after}（${formatChange(before, after)}）`
      try {
        if (settings.webhookType === 'bark') await sendBarkNotification(settings.webhookUrl, title, body)
      } catch (error) {
        console.error('Webhook 通知发送失败', error)
      }
    }
  }
}
