import { defineStore, type storeToRefs } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import {
  emptyDocument,
  hasDraft,
  transitionDocument,
  type DocumentEvent,
  type ProjectDocumentState,
} from '../application/project-document'

export const useProjectDocumentStore = defineStore('projectDocument', () => {
  const document = shallowRef(emptyDocument())
  function dispatch(event: DocumentEvent) {
    const next = transitionDocument(document.value, event)
    if (next === document.value) return false
    document.value = next
    return true
  }
  const open = computed(() => (document.value.kind === 'open' ? document.value : null))
  function form<K extends keyof ProjectDocumentState['drafts']>(key: K) {
    return computed({
      get: () => document.value.drafts[key],
      set: (value: ProjectDocumentState['drafts'][K]) => {
        dispatch({ type: 'forms', patch: { [key]: value } })
      },
    })
  }
  function selection(field: 'selectedPlacementId' | 'selectedRoadNodeId') {
    return computed({
      get: () => open.value?.[field] ?? null,
      set: (id: number | null) => {
        dispatch({ type: 'select', field, id })
      },
    })
  }
  const editorDirty = computed(() => hasDraft(document.value.drafts))
  const editingField = form('editingField')
  const hasPendingInput = computed(() => editorDirty.value || editingField.value !== null)
  function fieldState(form: 'details' | 'placement', blocked: boolean, editing = false) {
    dispatch({
      type: 'forms',
      patch: {
        [form === 'details' ? 'detailsDirty' : 'placementDirty']: blocked,
        editingField: editing ? form : editingField.value === form ? null : editingField.value,
      },
    })
  }
  const modifiedSinceLocalSave = computed(() => open.value?.modified ?? false)
  return {
    document,
    dispatch,
    imported: computed(() => open.value?.result ?? null),
    history: computed(() => open.value?.history ?? null),
    localRevision: computed(() => open.value?.revision ?? null),
    modifiedSinceLocalSave,
    selectedFileName: computed(() => document.value.fileName),
    selectedPlacementId: selection('selectedPlacementId'),
    selectedRoadNodeId: selection('selectedRoadNodeId'),
    errorMessage: ref(''),
    loading: ref(false),
    detailsDirty: form('detailsDirty'),
    placementDirty: form('placementDirty'),
    roadNodeDirty: form('roadNodeDirty'),
    pendingDetails: form('pendingDetails'),
    pendingPlacement: form('pendingPlacement'),
    pendingRoadNode: form('pendingRoadNode'),
    recoverySeed: form('recoverySeed'),
    editorDirty,
    hasPendingInput,
    editingField,
    fieldState,
    hasUnsavedWork: computed(() => hasPendingInput.value || modifiedSinceLocalSave.value),
  }
})
export type ProjectDocumentRefs = ReturnType<
  typeof storeToRefs<ReturnType<typeof useProjectDocumentStore>>
>
