import { defineStore, type storeToRefs } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { RecoverySummary } from '../domain/recovery'

import {
  transitionOperation,
  type LocalCommand,
  type LocalOperation,
} from '../application/project-document'
import { useProjectDocumentStore } from './project-document'
import { localApiErrorCode } from '../services/api-error'

/** Shared session feedback only; workflows, recovery ownership and lifecycle stay in adapters. */
export const useProjectSessionUiStore = defineStore('projectSessionUi', () => {
  const operation = shallowRef<LocalOperation>({ kind: 'idle' })
  const localBusy = computed(() => operation.value.kind === 'running')
  async function runLocal(
    command: LocalCommand,
    work: () => Promise<void>,
    onError: (cause: unknown) => boolean,
  ) {
    const next = transitionOperation(operation.value, { type: 'start', command })
    if (next === operation.value) return
    operation.value = next
    let outcome: 'finish' | 'failed' | 'conflict' = 'finish'
    try {
      await work()
    } catch (cause) {
      if (onError(cause))
        outcome = localApiErrorCode(cause) === 'revision-conflict' ? 'conflict' : 'failed'
    } finally {
      operation.value = transitionOperation(operation.value, { type: outcome })
    }
  }
  const localError = ref('')
  const localNotice = ref('')
  const projectsRefreshKey = ref(0)
  const templateMessage = ref('')
  const templateError = ref('')
  const signPinMessage = ref('')
  const recoveryCopies = ref<RecoverySummary[]>([])
  const recoveryStatus = ref<'idle' | 'pending' | 'saving' | 'saved' | 'error'>('idle')
  const document = useProjectDocumentStore()
  const saveState = computed(() => {
    if (recoveryStatus.value === 'error') return 'Копия восстановления не записана'
    if (recoveryStatus.value === 'pending' || recoveryStatus.value === 'saving')
      return 'Записываем копию восстановления…'
    if (document.hasPendingInput)
      return recoveryStatus.value === 'saved'
        ? 'Неприменённый ввод · копия восстановления записана'
        : 'Есть неприменённый ввод'
    if (document.modifiedSinceLocalSave)
      return recoveryStatus.value === 'saved'
        ? 'Копия восстановления записана · сохраните версию'
        : 'Есть несохранённые правки'
    return document.localRevision === null ? 'Не сохранён' : 'Сохранён'
  })
  // Assigned by the one recovery adapter, never by a reader of the projection.
  const activeRecoveryId = ref('')

  return {
    operation,
    runLocal,
    localBusy,
    localError,
    localNotice,
    projectsRefreshKey,
    templateMessage,
    templateError,
    signPinMessage,
    recoveryCopies,
    recoveryStatus,
    saveState,
    activeRecoveryId,
  }
})

export type ProjectSessionUiRefs = ReturnType<
  typeof storeToRefs<ReturnType<typeof useProjectSessionUiStore>>
>
