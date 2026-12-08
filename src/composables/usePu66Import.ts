import { computed, ref, watch } from 'vue'
import { localCalendarDate } from '../domain/pu66-review'
import type { Pu66ImportRestore } from '../domain/pu66-lifecycle'
import type * as api from '../services/local-pu66'
import { timed } from '../services/diagnostics'
export function usePu66Import(
  { previewPu66Files, applyPu66Files }: Pick<typeof api, 'previewPu66Files' | 'applyPu66Files'>,
  changed: () => Promise<void>,
) {
  const error = ref('')
  const notice = ref('')
  const importFiles = ref<File[]>([])
  const importPlan = ref<api.Pu66ImportPlan | null>(null)
  const importBusy = ref(false)
  const restoreKeys = ref<string[]>([])
  const restoreActor = ref('')
  const restoreDate = ref(localCalendarDate(new Date()))
  const importReady = ref(false)
  const restoration = computed<Pu66ImportRestore | null>(() =>
    restoreKeys.value.length
      ? { keys: [...restoreKeys.value], actor: restoreActor.value, date: restoreDate.value }
      : null,
  )
  watch(
    [restoreKeys, restoreActor, restoreDate],
    () => {
      importReady.value = false
    },
    { deep: true },
  )
  function selectImportFiles(files: File[]): void {
    importFiles.value = files
    importPlan.value = null
    restoreKeys.value = []
    importReady.value = false
    error.value = ''
    notice.value = ''
  }

  async function previewImport(): Promise<void> {
    if (importBusy.value || !importFiles.value.length) return
    importBusy.value = true
    importPlan.value = null
    error.value = ''
    notice.value = ''
    importReady.value = false
    try {
      importPlan.value = await timed('Просмотр импорта ПУ-66', () =>
        previewPu66Files(importFiles.value, restoration.value),
      )
      importReady.value = true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Не удалось проверить книги ПУ-66.'
    } finally {
      importBusy.value = false
    }
  }

  async function applyImport(): Promise<void> {
    if (importBusy.value || !importPlan.value || !importReady.value || !importFiles.value.length)
      return
    importBusy.value = true
    error.value = ''
    notice.value = ''
    try {
      const result = await timed('Импорт ПУ-66', () =>
        applyPu66Files(importFiles.value, importPlan.value!.fingerprint, restoration.value),
      )
      importPlan.value = null
      importFiles.value = []
      restoreKeys.value = []
      importReady.value = false
      await changed()
      notice.value =
        `ПУ-66: добавлено ${result.added}, обновлено ${result.updated}, возвращено ${result.restored}. ` +
        (result.backup ? `Резервная копия: private-data/backups/${result.backup}. ` : '') +
        'Импорт не подтверждает сверку.'
    } catch (cause) {
      importPlan.value = null
      error.value = `${cause instanceof Error ? cause.message : 'Не удалось импортировать ПУ-66.'} Выполните просмотр заново перед повторной записью.`
    } finally {
      importBusy.value = false
    }
  }
  return {
    importFiles,
    importPlan,
    importBusy,
    restoreKeys,
    restoreActor,
    restoreDate,
    importReady,
    error,
    notice,
    selectImportFiles,
    previewImport,
    applyImport,
  }
}
