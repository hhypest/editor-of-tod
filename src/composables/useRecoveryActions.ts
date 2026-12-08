import { revisionDelivery, type RevisionCursor } from '../application/project-revisions'
import type { useProjectSessionUiStore } from '../stores/project-session-ui'
import { nextTick, type Ref } from 'vue'
import type { useProjectDocument } from './useProjectDocument'
import type { useProjectRecovery } from './useProjectRecovery'
import type { EditorDraftState } from './useEditorDraftState'

export interface RecoveryActionEditor {
  projectDocument: Pick<ReturnType<typeof useProjectDocument>, 'openDocument'>
  drafts: Pick<EditorDraftState, 'restoreInput'>
  loading: Readonly<Ref<boolean>>
  localBusy: Ref<boolean>
  localError: Ref<string>
  localNotice: Ref<string>
  hasUnsavedWork: Readonly<Ref<boolean>>
  cursor(): RevisionCursor
  runLocal: ReturnType<typeof useProjectSessionUiStore>['runLocal']
  beginSession(id: string): void
  onProjectOpened(): void
  showLocalError(cause: unknown): void
}

type RecoveryActions = Pick<
  ReturnType<typeof useProjectRecovery>,
  'recoveryCopies' | 'activeRecoveryId' | 'flush' | 'claim' | 'release' | 'remove' | 'refresh'
>

/** Confirms opening and hydrates the saved form input after the document view is mounted. */
export function useRecoveryActions(editor: RecoveryActionEditor, recovery: RecoveryActions) {
  const {
    projectDocument,
    loading,
    localBusy,
    localError,
    localNotice,
    hasUnsavedWork,
    beginSession,
    onProjectOpened,
    showLocalError,
  } = editor
  const {
    recoveryCopies,
    activeRecoveryId,
    flush: flushRecovery,
    refresh: refreshRecoveries,
  } = recovery
  async function openRecovery(sessionId: string): Promise<void> {
    if (localBusy.value || loading.value) return
    if (
      hasUnsavedWork.value &&
      !window.confirm('Есть правки без сохранённой копии. Открыть копию восстановления?')
    )
      return
    const started = editor.cursor()
    const current = () => revisionDelivery(started, editor.cursor()) === 'current'
    await editor.runLocal(
      'claim',
      async () => {
        if (hasUnsavedWork.value && !(await flushRecovery())) return
        if (!current()) return
        localError.value = ''
        const version = recoveryCopies.value.find((copy) => copy.sessionId === sessionId)?.version
        if (!version) throw new Error('Обновите список копий восстановления.')
        const record = await recovery.claim(sessionId, version)
        if (!current()) {
          if (record.sessionId !== activeRecoveryId.value) {
            await recovery.release(record.sessionId)
            await refreshRecoveries()
          }
          return
        }
        const roadNode = record.placementDraft?.kind === 'road-node' ? record.placementDraft : null
        const placement = record.placementDraft?.kind === 'road-node' ? null : record.placementDraft
        beginSession(record.sessionId)
        projectDocument.openDocument({
          result: {
            scheme: record.scheme,
            format: 'scheme-v17',
            warnings: ['Восстановлена рабочая копия; проверьте ввод и сохраните проект.'],
          },
          fileName: record.fileName,
          revision: record.baseRevision,
          modified: true,
          selectedPlacementId: placement?.id ?? record.scheme.placements[0]?.id ?? null,
          selectedRoadNodeId: roadNode?.id ?? null,
        })
        const opened = editor.cursor()
        onProjectOpened()
        await nextTick()
        if (revisionDelivery(opened, editor.cursor()) !== 'current') return
        editor.drafts.restoreInput({
          details: record.detailsDraft,
          placement,
          ...(roadNode ? { roadNode } : {}),
        })
        localNotice.value =
          'Рабочая копия восстановлена. Примените ввод в форме и сохраните проект.'
      },
      (cause) => {
        if (!current()) return false
        showLocalError(cause)
        return true
      },
    )
  }

  async function discardRecovery(sessionId: string, version: number): Promise<void> {
    if (localBusy.value || sessionId === activeRecoveryId.value) return
    const started = editor.cursor()
    await editor.runLocal(
      'discard',
      async () => {
        localError.value = ''
        await recovery.remove(sessionId, version)
        await refreshRecoveries()
      },
      (cause) => {
        if (revisionDelivery(started, editor.cursor()) === 'switched') return false
        showLocalError(cause)
        return true
      },
    )
  }

  return { openRecovery, discardRecovery }
}
