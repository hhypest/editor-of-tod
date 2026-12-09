import type { DatabaseSync } from 'node:sqlite'
import { ProjectSourceStore } from './project-source-store.ts'
import { ProjectRepository } from './project-repository.ts'
import { RecoveryRepository } from '../recovery/recovery-repository.ts'

export type RecoveryStorage = Pick<
  RecoveryRepository,
  'list' | 'get' | 'claim' | 'renew' | 'release' | 'save' | 'delete'
>

/** Project revisions and recovery sessions refer to the same source store. */
export function createProjectStorage(db: DatabaseSync, clock: () => string) {
  const projectSources = new ProjectSourceStore(db)
  const projects = new ProjectRepository(db, projectSources, clock)
  const recovery = new RecoveryRepository(db, projectSources, clock)
  return { projects, recovery }
}
