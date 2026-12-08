import { computed, ref, watch, type Ref } from 'vue'
import { localCalendarDate } from '../domain/pu66-review'
import type { DocumentRecord } from '../domain/normative-documents'
import type * as api from '../services/local-signs'
import type { SignImportPlan, SignSourceInput } from '../services/local-signs'
import { timed } from '../services/diagnostics'
import { signDocumentOptions } from '../presentation/sign-documents'
export function useSignArchiveImport(
  { previewSignFiles, applySignFiles }: Pick<typeof api, 'previewSignFiles' | 'applySignFiles'>,
  documents: Readonly<Ref<DocumentRecord[]>>,
  locked: () => boolean,
  changed: () => Promise<void>,
) {
  const signArchive = ref<File | null>(null)
  const signPdf = ref<File | null>(null)
  /** Документ библиотеки, с которым сверен архив; пусто — код и версия вводятся вручную. */
  const signDocumentId = ref<number | ''>('')
  const today = localCalendarDate(new Date())
  const signDocuments = computed(() => signDocumentOptions(documents.value, today))
  const signDocumentCode = ref('ГОСТ Р 52290-2024')
  const signEdition = ref('2024')
  const signPlan = ref<SignImportPlan | null>(null)
  let sourceVersion = 0
  watch(
    signDocuments,
    (options) => {
      if (signDocumentId.value === '') {
        signDocumentId.value = options.find((item) => item.status === 'current')?.document.id ?? ''
      } else if (!options.some((item) => item.document.id === signDocumentId.value))
        signDocumentId.value = ''
    },
    { immediate: true },
  )
  watch(
    [signDocumentId, signDocumentCode, signEdition, signArchive, signPdf],
    () => {
      sourceVersion++
      signPlan.value = null
    },
    { flush: 'sync' },
  )
  const signBusy = ref(false)
  const signNotice = ref('')
  const signError = ref('')
  function changeSignFiles(file: File | null, kind: 'zip' | 'pdf'): void {
    if (kind === 'zip') signArchive.value = file
    else signPdf.value = file
    signPlan.value = null
    signError.value = ''
    signNotice.value = ''
  }

  function signSource(): SignSourceInput {
    return signDocumentId.value === ''
      ? { documentCode: signDocumentCode.value, edition: signEdition.value, pdf: signPdf.value }
      : { documentId: signDocumentId.value }
  }

  async function previewSigns(): Promise<void> {
    if (signBusy.value || !signArchive.value || locked()) return
    signBusy.value = true
    signError.value = ''
    signNotice.value = ''
    signPlan.value = null
    const version = sourceVersion
    try {
      const plan = await timed('Просмотр ZIP знаков', () =>
        previewSignFiles(signArchive.value!, signSource()),
      )
      if (version === sourceVersion) signPlan.value = plan
    } catch (cause) {
      if (version === sourceVersion)
        signError.value = cause instanceof Error ? cause.message : 'Не удалось проверить архив.'
    } finally {
      signBusy.value = false
    }
  }

  async function applySigns(): Promise<void> {
    if (signBusy.value || !signPlan.value || !signArchive.value || locked()) return
    signBusy.value = true
    signError.value = ''
    try {
      const result = await timed('Запись ZIP знаков', () =>
        applySignFiles(signArchive.value!, signSource(), signPlan.value!.fingerprint),
      )
      signPlan.value = null
      signArchive.value = null
      signPdf.value = null
      await changed()
      signNotice.value = `Знаки: новых ${result.added}, изменено изображений ${result.changedCodes.length}, сменилась только версия источника у ${result.relabelled}, исключено из текущего набора ${result.retired}. ${result.backup ? `Резервная копия: private-data/backups/${result.backup}.` : 'Изменений нет.'}`
    } catch (cause) {
      signPlan.value = null
      signError.value = `${cause instanceof Error ? cause.message : 'Не удалось записать каталог.'} Повторите просмотр перед записью.`
    } finally {
      signBusy.value = false
    }
  }
  return {
    signArchive,
    signPdf,
    signDocumentId,
    signDocuments,
    signDocumentCode,
    signEdition,
    signPlan,
    signBusy,
    signError,
    signNotice,
    changeSignFiles,
    previewSigns,
    applySigns,
  }
}
