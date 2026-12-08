import { storeToRefs } from 'pinia'
import { noPendingInput, type ProjectDocumentState } from '../application/project-document'
import { useProjectDocumentStore } from '../stores/project-document'

export function useEditorDraftState(store = useProjectDocumentStore()) {
  const {
    detailsDirty,
    placementDirty,
    roadNodeDirty,
    pendingDetails,
    pendingPlacement,
    pendingRoadNode,
    recoverySeed,
    editorDirty,
  } = storeToRefs(store)
  return {
    detailsDirty,
    placementDirty,
    roadNodeDirty,
    pendingDetails,
    pendingPlacement,
    pendingRoadNode,
    recoverySeed,
    editorDirty,
    clearDirty: () =>
      store.dispatch({
        type: 'forms',
        patch: {
          editingField: null,
          detailsDirty: false,
          placementDirty: false,
          roadNodeDirty: false,
        },
      }),
    restoreInput: (seed: NonNullable<ProjectDocumentState['drafts']['recoverySeed']>) =>
      store.dispatch({
        type: 'forms',
        patch: {
          pendingDetails: seed.details,
          pendingPlacement: seed.placement,
          pendingRoadNode: seed.roadNode ?? null,
          recoverySeed: seed,
        },
      }),
    clearPending: () => store.dispatch({ type: 'forms', patch: noPendingInput }),
  }
}
export type EditorDraftState = ReturnType<typeof useEditorDraftState>
