import { getLatestImport, linkStudioDraftRecord, listStudioDraftRecords, listTopics, rejectStudioDraftSuggestion, saveStudioDraftRecord, unlinkStudioDraftRecord, updateTopic } from './db.ts'
import type { PublishedStore } from './published.ts'

/**
 * 基于 PostgreSQL 的发布追踪数据访问实现，供路由与导入后的自动匹配使用。
 * markTopicPublished 只把未放弃、未发布的选题改为已发布；选题不存在时什么也不做。
 */
export const dbPublishedStore: PublishedStore = {
  listRecords: () => listStudioDraftRecords(),
  saveRecord: saveStudioDraftRecord,
  linkRecord: linkStudioDraftRecord,
  rejectSuggestion: rejectStudioDraftSuggestion,
  unlinkRecord: unlinkStudioDraftRecord,
  latestNotes: async () => (await getLatestImport('xiaohongshu-note-list'))?.contentItems ?? [],
  markTopicPublished: async (topicId) => {
    const topic = (await listTopics()).find((item) => item.id === topicId)
    if (topic && topic.status !== 'dropped' && topic.status !== 'published') await updateTopic(topicId, { status: 'published' })
  },
}
