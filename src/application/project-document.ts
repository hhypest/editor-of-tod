import type { ImportResult } from '../domain/import'
import type { Scheme } from '../domain/model'
import {
  recordEdit,
  redoEdit,
  startHistory,
  undoEdit,
  type EditHistory,
} from '../domain/edit-history'
import { clearPinsAfterSignChange } from '../domain/sign-images'
import type { SchemeDetailsDraft } from '../domain/edit-details'
import type { PlacementDraft } from '../domain/edit-placements'
import type { RoadNodeDraft } from '../domain/road-node-draft'

export interface OpenProjectDocument {
  result: ImportResult
  fileName: string
  revision: number | null
  modified: boolean
  selectedPlacementId: number | null
  selectedRoadNodeId?: number | null
}

type Drafts = {
  editingField: 'details' | 'placement' | null
  detailsDirty: boolean
  placementDirty: boolean
  roadNodeDirty: boolean
  pendingDetails: SchemeDetailsDraft | null
  pendingPlacement: PlacementDraft | null
  pendingRoadNode: RoadNodeDraft | null
  recoverySeed: {
    details: SchemeDetailsDraft | null
    placement: PlacementDraft | null
    roadNode?: RoadNodeDraft | null
  } | null
}
const cleanForms = {
  editingField: null,
  detailsDirty: false,
  placementDirty: false,
  roadNodeDirty: false,
}
export const noPendingInput = {
  pendingDetails: null,
  pendingPlacement: null,
  pendingRoadNode: null,
  recoverySeed: null,
}
export type ProjectDocumentState = { fileName: string; drafts: Drafts } & (
  | { kind: 'empty' }
  | {
      kind: 'open'
      result: ImportResult
      history: EditHistory<Scheme>
      revision: number | null
      modified: boolean
      selectedPlacementId: number | null
      selectedRoadNodeId: number | null
    }
)
export const emptyDocument = (): ProjectDocumentState => ({
  kind: 'empty',
  fileName: '',
  drafts: { ...cleanForms, ...noPendingInput },
})
export function hasDraft(drafts: Drafts) {
  return drafts.detailsDirty || drafts.placementDirty || drafts.roadNodeDirty
}
export type DocumentEvent =
  | { type: 'open'; input: OpenProjectDocument }
  | { type: 'clear'; fileName: string }
  | { type: 'forms'; patch: Partial<Drafts> }
  | { type: 'commit'; scheme: Scheme }
  | { type: 'back' | 'forward' }
  | { type: 'revision'; revision: number; modified: boolean }
  | { type: 'warnings'; warnings: string[] }
  | { type: 'select'; field: 'selectedPlacementId' | 'selectedRoadNodeId'; id: number | null }

function checkRevision(revision: number) {
  if (!Number.isSafeInteger(revision) || revision < 1)
    throw new RangeError('Некорректная версия проекта.')
}

/** One transition publishes a consistent document, history, base revision and form state. */
export function transitionDocument(
  state: ProjectDocumentState,
  event: DocumentEvent,
): ProjectDocumentState {
  switch (event.type) {
    case 'open': {
      const input = event.input
      if (input.revision !== null) checkRevision(input.revision)
      return {
        kind: 'open',
        fileName: input.fileName,
        result: input.result,
        history: startHistory(input.result.scheme),
        modified: input.modified,
        revision: input.revision,
        selectedPlacementId: input.selectedPlacementId,
        selectedRoadNodeId: input.selectedRoadNodeId ?? null,
        drafts: { ...state.drafts, ...cleanForms },
      }
    }
    case 'clear':
      return { kind: 'empty', fileName: event.fileName, drafts: { ...state.drafts, ...cleanForms } }
    case 'forms': {
      const drafts = { ...state.drafts, ...event.patch }
      return state.kind === 'empty' && (hasDraft(drafts) || drafts.editingField)
        ? state
        : { ...state, drafts }
    }
  }
  if (state.kind === 'empty') return state
  switch (event.type) {
    case 'commit': {
      if (event.scheme.id !== state.result.scheme.id) return state
      const scheme = clearPinsAfterSignChange(state.result.scheme, event.scheme)
      return {
        ...state,
        result: { ...state.result, scheme },
        history: recordEdit(state.history, scheme),
        modified: true,
        drafts: { ...state.drafts, ...cleanForms },
      }
    }
    case 'back':
    case 'forward': {
      if (hasDraft(state.drafts) || state.drafts.editingField) return state
      const history = event.type === 'back' ? undoEdit(state.history) : redoEdit(state.history)
      return history === state.history
        ? state
        : {
            ...state,
            history,
            result: { ...state.result, scheme: history.present },
            modified: true,
          }
    }
    case 'revision':
      checkRevision(event.revision)
      return { ...state, revision: event.revision, modified: event.modified }
    case 'warnings':
      return { ...state, result: { ...state.result, warnings: event.warnings } }
    case 'select':
      return { ...state, [event.field]: event.id }
  }
}
export type LocalCommand = 'open' | 'save' | 'save-copy' | 'restore' | 'claim' | 'discard'
export type LocalOperation =
  { kind: 'idle' } | { kind: 'running' | 'failed' | 'conflict'; command: LocalCommand }

export function transitionOperation(
  state: LocalOperation,
  event: { type: 'start'; command: LocalCommand } | { type: 'finish' | 'failed' | 'conflict' },
): LocalOperation {
  if (event.type === 'start')
    return state.kind === 'running' ? state : { kind: 'running', command: event.command }
  if (state.kind !== 'running') return state
  return event.type === 'finish' ? { kind: 'idle' } : { kind: event.type, command: state.command }
}
