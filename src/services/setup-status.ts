import { z } from 'zod'
import { projectSummarySchema } from '../domain/local-projects'
import { parseLocalData, requestLocalData } from './local-data'

export interface SetupRegistryStatus {
  cards: number
  signs: number
  projects: number
}

/** The existing endpoints and their list limits are preserved; this is not a readiness verdict. */
export async function loadSetupStatus(
  onStartupProjects?: (available: boolean) => void,
): Promise<SetupRegistryStatus> {
  const rows = async (url: string) =>
    parseLocalData(z.array(z.unknown()), await requestLocalData(url))
  const [cards, signs, projects] = await Promise.all([
    rows('/api/pu66'),
    rows('/api/signs'),
    rows('/api/projects').then(
      (projects) => {
        // Initial navigation can use this response even if a different registry is offline.
        onStartupProjects?.(
          projects.length > 0 && projectSummarySchema.array().safeParse(projects).success,
        )
        return projects
      },
      (cause: unknown) => {
        onStartupProjects?.(false)
        throw cause
      },
    ),
  ])
  return { cards: cards.length, signs: signs.length, projects: projects.length }
}

const deferredKey = 'tod.setup.deferred'
export const firstRunPorts = {
  loadStatus: loadSetupStatus,
  isDeferred(): boolean {
    try {
      return sessionStorage.getItem(deferredKey) === '1'
    } catch {
      return false
    }
  },
  defer(): void {
    try {
      sessionStorage.setItem(deferredKey, '1')
    } catch {
      /* The current window can still close setup. */
    }
  },
}
