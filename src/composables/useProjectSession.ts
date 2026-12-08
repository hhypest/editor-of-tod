import type { EditorWindowCommands } from './project-view-commands'
import { storeToRefs } from 'pinia'
import { useProjectDocumentStore } from '../stores/project-document'
import { useProjectSessionUiStore } from '../stores/project-session-ui'
import { storedProjectDocument, PU66_LINKED_WARNING } from '../application/project-opening'
import type { Scheme } from '../domain/model'
import { loadSignCatalogSnapshot } from '../services/local-signs'
import { reportError } from '../services/diagnostics'
import { localApiErrorCode } from '../services/api-error'
import { useNormativeRules } from './useNormativeRules'
import {
  getLocalProject,
  listRecoveryDrafts,
  restoreLocalRevision,
  saveLocalProject,
  createRecoveryRepository,
} from '../services/local-projects'
import { useProjectRecovery } from './useProjectRecovery'
import { useBrowserLifecycle } from './useBrowserLifecycle'
import { useSessionCursor } from './useSessionCursor'
import { useProjectPersistence } from './useProjectPersistence'
import { useEditorDraftState } from './useEditorDraftState'
import { useProjectFiles } from './useProjectFiles'
import { useRecoveryActions } from './useRecoveryActions'
import { downloadProjectJson } from '../services/project-download'
import { useTemplateActions } from './useTemplateActions'
import { useProjectDocument } from './useProjectDocument'

/** Composes one stable editor session from document, workflow and infrastructure adapters. */
export function useProjectSession(
  onProjectOpened: (reason?: 'new' | 'assembled') => void,
): EditorWindowCommands {
  const { rules: normativeRules } = useNormativeRules()
  const documentStore = useProjectDocumentStore()
  const ui = useProjectSessionUiStore()
  const { hasUnsavedWork, editingField } = storeToRefs(documentStore)
  const sessionState = storeToRefs(ui)
  const drafts = useEditorDraftState(documentStore)
  const projectDocument = useProjectDocument(documentStore, ui)
  const {
    imported,
    selectedFileName,
    errorMessage,
    loading,
    modifiedSinceLocalSave,
    localRevision,
    selectedPlacementId,
  } = projectDocument
  const {
    detailsDirty,
    placementDirty,
    roadNodeDirty,
    pendingDetails,
    pendingPlacement,
    pendingRoadNode,
    editorDirty,
  } = drafts
  const { localBusy, localError, localNotice, projectsRefreshKey } = sessionState
  const { templateMessage, templateError, onDetailsApplied, buildDraftTemplate, pinCurrentSigns } =
    useTemplateActions(
      {
        imported,
        editorDirty,
        localBusy,
        selectedPlacementId,
        normativeRules,
        onProjectApplied: projectDocument.commitScheme,
      },
      { loadCatalog: loadSignCatalogSnapshot },
      sessionState,
    )
  const cursor = useSessionCursor([
    () => imported.value?.scheme,
    detailsDirty,
    placementDirty,
    roadNodeDirty,
    pendingDetails,
    pendingPlacement,
    pendingRoadNode,
  ])
  const revisionCursor = cursor.snapshot
  const recoveryCopyId = crypto.randomUUID()
  const windowOwnerId = crypto.randomUUID()
  const recovery = useProjectRecovery(
    {
      recoveryCopyId,
      repository: createRecoveryRepository(windowOwnerId),
      list: listRecoveryDrafts,
      hasUnsavedWork,
      changes: [
        imported,
        editingField,
        detailsDirty,
        placementDirty,
        roadNodeDirty,
        pendingDetails,
        pendingPlacement,
        pendingRoadNode,
        modifiedSinceLocalSave,
        localRevision,
      ],
      showError: showLocalError,
      snapshot(sessionId) {
        if (!imported.value || !hasUnsavedWork.value) return null
        return {
          sessionId,
          scheme: imported.value.scheme,
          baseRevision: localRevision.value,
          detailsDraft:
            detailsDirty.value || editingField.value === 'details' ? pendingDetails.value : null,
          placementDraft: roadNodeDirty.value
            ? pendingRoadNode.value
            : placementDirty.value || editingField.value === 'placement'
              ? pendingPlacement.value
              : null,
          fileName: selectedFileName.value,
        }
      },
    },
    sessionState,
  )
  const { activeRecoveryId, flush: flushRecovery, clear: clearRecovery } = recovery

  function beginSession(recoveryCopyId: string = crypto.randomUUID()): void {
    cursor.begin()
    errorMessage.value = ''
    if (!localBusy.value) ui.operation = { kind: 'idle' }
    recovery.begin(recoveryCopyId)
    drafts.clearPending()
    templateMessage.value = ''
    templateError.value = ''
  }

  useBrowserLifecycle({
    start: recovery.start,
    stop() {
      cursor.begin()
      recovery.stop()
    },
    beforeUnload: recovery.beforeUnload,
    pageHide: recovery.releaseOnExit,
    visible: () => void recovery.heartbeat(),
  })

  function showLocalError(cause: unknown): void {
    // Текст ответа базы может содержать ключ переезда или имя файла — пишется только тип ошибки.
    reportError('Операция с локальной базой', cause)
    localError.value =
      cause instanceof Error ? cause.message : 'Операция с локальной базой не удалась.'
    if (localApiErrorCode(cause) === 'revision-conflict') {
      localError.value += ' Ваши правки остались открытыми. Обновите список проектов.'
      localError.value +=
        ' Для отдельной копии сначала завершите ввод в формах, затем используйте «Сохранить как новый проект» в «Действия с проектом».'
    }
  }

  const { saveLocally, saveAsNew, restoreLocal, openLocal } = useProjectPersistence(
    {
      imported,
      runLocal: ui.runLocal,
      acknowledgeRevision: (revision, modified) =>
        documentStore.dispatch({ type: 'revision', revision, modified }),
      openSavedCopy: (result, revision) =>
        projectDocument.openDocument({
          result,
          revision,
          modified: false,
          fileName: `Сохранённый проект · версия ${revision}`,
          selectedPlacementId: selectedPlacementId.value,
          selectedRoadNodeId: projectDocument.selectedRoadNodeId.value,
        }),
      localRevision,
      localBusy,
      loading,
      editorDirty,
      hasUnsavedWork,
      localError,
      localNotice,
      projectsRefreshKey,
      cursor: revisionCursor,
      recoveryId: () => activeRecoveryId.value,
      beginSession,
      openProjectRecord,
      flushRecovery,
      clearRecovery,
      showLocalError,
    },
    { save: saveLocalProject, restore: restoreLocalRevision, get: getLocalProject },
  )

  function openProjectRecord(scheme: Scheme, revision: number, storedSchemaVersion?: number): void {
    beginSession()
    projectDocument.openDocument(storedProjectDocument(scheme, revision, storedSchemaVersion))
    onProjectOpened()
  }

  const onProjectApplied = projectDocument.commitScheme

  function onPu66Linked(scheme: Scheme): void {
    if (!onProjectApplied(scheme) || !imported.value) return
    documentStore.dispatch({
      type: 'warnings',
      warnings: [
        ...imported.value.warnings.filter(
          (warning) => !warning.startsWith('Локальная карточка ПУ-66 закреплена'),
        ),
        PU66_LINKED_WARNING,
      ],
    })
  }

  function stepBack(): void {
    if (!projectDocument.stepHistory('back')) return
    templateMessage.value = ''
    templateError.value = ''
  }

  function stepForward(): void {
    if (!projectDocument.stepHistory('forward')) return
    templateMessage.value = ''
    templateError.value = ''
  }

  const { onFileSelected, exportCurrentProject, exportOriginalProject, createProject } =
    useProjectFiles(
      {
        projectDocument,
        cursor: revisionCursor,
        editorDirty,
        hasUnsavedWork,
        localError,
        localNotice,
        beginSession,
        flushRecovery,
        onProjectOpened,
      },
      downloadProjectJson,
    )
  const { openRecovery, discardRecovery } = useRecoveryActions(
    {
      projectDocument,
      cursor: revisionCursor,
      runLocal: ui.runLocal,
      drafts,
      loading,
      localBusy,
      localError,
      localNotice,
      hasUnsavedWork,
      beginSession,
      onProjectOpened,
      showLocalError,
    },
    recovery,
  )

  return {
    saveLocally,
    projectHubCommands: {
      openRecovery,
      discardRecovery,
      createProject,
      openLocal,
      restoreLocal,
      onFileSelected,
    },
    editorWorkspaceCommands: {
      saveAsNew,
      exportCurrentProject,
      exportOriginalProject,
      stepBack,
      stepForward,
      onPu66Linked,
      buildDraftTemplate,
      pinCurrentSigns,
      onProjectApplied,
      onDetailsApplied,
    },
  }
}
