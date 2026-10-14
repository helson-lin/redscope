import { StudioWorkspace } from '../../../components/dashboard/studio-workspace'

/**
 * Render the authenticated content-creation route inside the dashboard layout.
 * @param props.searchParams Optional `draft` id to open from the draft box, or `topic` id from the topic library
 * (opens that topic's latest draft or prefills a topic-based draft). Repeated params are ignored.
 * @returns The interactive X-to-Xiaohongshu workspace.
 * @remarks The child handles network/storage errors; rendering itself has no side effects.
 */
export default async function StudioPage({ searchParams }: { searchParams: Promise<{ topic?: string | string[]; draft?: string | string[] }> }) {
  const { topic, draft } = await searchParams
  return <StudioWorkspace topicId={typeof topic === 'string' ? topic : null} draftId={typeof draft === 'string' ? draft : null} />
}
