import type { Scheme } from '../domain/model'

export interface DocumentCommands {
  onFileSelected(event: Event): Promise<void>
  createProject(scheme: Scheme): Promise<void>
  onProjectApplied(scheme: Scheme): void
  onPu66Linked(scheme: Scheme): void
  exportCurrentProject(): void
  exportOriginalProject(): void
}

export interface PersistenceCommands {
  openLocal(id: string): Promise<void>
  restoreLocal(id: string, sourceRevision: number, expectedRevision: number): Promise<void>
  saveLocally(): Promise<void>
  saveAsNew(): Promise<void>
}

export interface HistoryCommands {
  stepBack(): void
  stepForward(): void
}

export interface RecoveryCommands {
  openRecovery(recoveryCopyId: string): Promise<void>
  discardRecovery(recoveryCopyId: string, version: number): Promise<void>
}

export interface TemplateCommands {
  onDetailsApplied(
    scheme: Scheme,
    cancelled?: () => void,
    blockedLayer?: (next: Scheme) => string | undefined,
  ): void
  buildDraftTemplate(): void
  pinCurrentSigns(): Promise<void>
}

export type ProjectHubCommands = RecoveryCommands &
  Pick<DocumentCommands, 'onFileSelected' | 'createProject'> &
  Pick<PersistenceCommands, 'openLocal' | 'restoreLocal'>

export type EditorWorkspaceCommands = HistoryCommands &
  TemplateCommands &
  Pick<
    DocumentCommands,
    'onProjectApplied' | 'onPu66Linked' | 'exportCurrentProject' | 'exportOriginalProject'
  > &
  Pick<PersistenceCommands, 'saveAsNew'>

export interface EditorWindowCommands extends Pick<PersistenceCommands, 'saveLocally'> {
  projectHubCommands: ProjectHubCommands
  editorWorkspaceCommands: EditorWorkspaceCommands
}
