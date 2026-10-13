import { StudioWorkspace } from '../../../components/dashboard/studio-workspace'

/**
 * Render the authenticated content-creation route inside the dashboard layout.
 * @returns The interactive X-to-Xiaohongshu workspace; accepts no parameters.
 * @remarks The child handles network/storage errors; rendering itself has no side effects.
 */
export default function StudioPage() {
  return <StudioWorkspace />
}
