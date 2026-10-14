import { FeedBoard } from '@/components/dashboard/feed-board'

/**
 * 选题池路由。
 * @returns 选题池看板；数据加载、轮询与写操作由客户端组件处理。
 */
export default function FeedsPage() {
  return <FeedBoard />
}
