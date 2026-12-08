import { storeToRefs } from 'pinia'
import type { Scheme } from '../domain/model'
import type { OpenProjectDocument } from '../application/project-document'
import { useProjectDocumentStore } from '../stores/project-document'
import { useProjectSessionUiStore } from '../stores/project-session-ui'

const PIN_RESET_MESSAGE =
  'Закрепление версий PNG снято. Лист использует текущие изображения каталога. На этапе «Знаки и объекты» нажмите «Закрепить версии PNG», затем заново проверьте знаки перед выпуском.'

export function useProjectDocument(
  store = useProjectDocumentStore(),
  feedback = useProjectSessionUiStore(),
) {
  const {
    imported,
    history,
    selectedFileName,
    errorMessage,
    loading,
    modifiedSinceLocalSave,
    localRevision,
    selectedPlacementId,
    selectedRoadNodeId,
  } = storeToRefs(store)

  function clearDocument(fileName: string) {
    feedback.signPinMessage = ''
    errorMessage.value = ''
    store.dispatch({ type: 'clear', fileName })
  }
  function openDocument(input: OpenProjectDocument) {
    feedback.signPinMessage = ''
    store.dispatch({ type: 'open', input })
  }
  function applyEdit(event: { type: 'back' | 'forward' } | { type: 'commit'; scheme: Scheme }) {
    const previous = imported.value?.scheme
    if (!previous || !store.dispatch(event)) return false
    const next = imported.value!.scheme
    if (previous.signImages.catalog && !next.signImages.catalog)
      feedback.signPinMessage = PIN_RESET_MESSAGE
    else if (next.signImages.catalog) feedback.signPinMessage = ''
    return true
  }
  return {
    imported,
    history,
    selectedFileName,
    errorMessage,
    loading,
    modifiedSinceLocalSave,
    localRevision,
    selectedPlacementId,
    selectedRoadNodeId,
    clearDocument,
    openDocument,
    commitScheme: (scheme: Scheme) => applyEdit({ type: 'commit', scheme }),
    stepHistory: (direction: 'back' | 'forward') => applyEdit({ type: direction }),
  }
}
