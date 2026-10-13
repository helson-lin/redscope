import { StudioWorkspace } from '../../../components/dashboard/studio-workspace'

/**
 * Render the authenticated content-creation route inside the dashboard layout.
 * @param props.searchParams Optional `topic` id from the topic library; the workspace prefills the creative direction from it.
 * @returns The interactive X-to-Xiaohongshu workspace.
 * @remarks The child handles network/storage errors; rendering itself has no side effects.
 */
export default async function StudioPage({ searchParams }: { searchParams: Promise<{ topic?: string | string[] }> }) {
  const { topic } = await searchParams
  return <StudioWorkspace topicId={typeof topic === 'string' ? topic : null} />
}
