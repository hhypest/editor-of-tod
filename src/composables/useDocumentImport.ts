import { computed, onBeforeUnmount, reactive, ref, watch, type Ref } from 'vue'
import {
  normalizeDocumentCode,
  documentLabel,
  suggestFromFilename,
  type DocumentMeta,
  type DocumentRecord,
} from '../domain/normative-documents'
import type { DocumentCandidate, DocumentIdentification } from '../domain/document-identification'
import { timed } from '../services/diagnostics'
import type * as api from '../services/local-documents'
import type { DocumentPreview } from '../services/local-documents'
import { emptyDocumentMeta } from '../presentation/document-library'
export function useDocumentImport(
  {
    identifyDocument,
    previewDocument,
    applyDocument,
    MAX_DOCUMENT_BYTES,
  }: Pick<
    typeof api,
    'identifyDocument' | 'previewDocument' | 'applyDocument' | 'MAX_DOCUMENT_BYTES'
  >,
  baseDocuments: Readonly<Ref<DocumentRecord[]>>,
  today: string,
  locked: () => boolean,
  { busy, error, notice }: { busy: Ref<boolean>; error: Ref<string>; notice: Ref<string> },
  changed: () => Promise<void>,
) {
  const file = ref<File | null>(null)
  const form = reactive<DocumentMeta>(emptyDocumentMeta(today))
  const preview = ref<DocumentPreview | null>(null)
  const identification = ref<DocumentIdentification | null>(null)
  const identifying = ref(false)
  const identificationError = ref('')
  const filenameSuggestion = computed(() => suggestFromFilename(file.value?.name ?? ''))
  const identificationChoice = ref<'candidate' | 'manual' | null>(null)
  const selectedType = ref<DocumentCandidate['documentType'] | null>(null)
  const manualFields = new Set<keyof DocumentMeta>()
  let identificationRequest = 0
  onBeforeUnmount(() => {
    identificationRequest++
  })
  watch(form, () => {
    preview.value = null
  })
  async function chooseFile(chosen: File | null): Promise<void> {
    const request = ++identificationRequest
    file.value = chosen
    preview.value = null
    notice.value = ''
    error.value = ''
    identification.value = null
    identificationError.value = ''
    identificationChoice.value = null
    selectedType.value = null
    identifying.value = false
    const empty = emptyDocumentMeta(today)
    for (const key of ['code', 'edition', 'title', 'kind', 'amendsId'] as const) {
      if (!manualFields.has(key)) Object.assign(form, { [key]: empty[key] })
    }
    if (!chosen) return
    if (!/\.pdf$/i.test(chosen.name)) {
      error.value = 'Выберите файл PDF.'
      return
    }
    if (chosen.size > MAX_DOCUMENT_BYTES) {
      error.value = 'PDF больше 40 МБ.'
      return
    }
    identifying.value = true
    try {
      const result = await identifyDocument(chosen)
      if (request === identificationRequest) identification.value = result
    } catch (cause) {
      if (request === identificationRequest)
        identificationError.value =
          cause instanceof Error ? cause.message : 'Не удалось определить документ.'
    } finally {
      if (request === identificationRequest) identifying.value = false
    }
  }

  function metaEdited(key: keyof DocumentMeta): void {
    manualFields.add(key)
    preview.value = null
  }

  function useCandidate(candidate: DocumentCandidate): void {
    Object.assign(form, {
      code: candidate.code,
      edition: candidate.edition,
      title: candidate.title,
      kind: candidate.kind,
    })
    const parents = baseDocuments.value.filter(
      (item) =>
        normalizeDocumentCode(item.code) === candidate.code &&
        item.edition.trim() === candidate.baseEdition,
    )
    form.amendsId =
      candidate.documentType !== 'base' && parents.length === 1 ? parents[0]!.id : null
    for (const key of ['code', 'edition', 'title', 'kind', 'amendsId'] as const)
      manualFields.delete(key)
    selectedType.value = candidate.documentType
    identificationChoice.value = 'candidate'
    error.value = ''
  }

  function useManualMeta(): void {
    identificationChoice.value = 'manual'
    selectedType.value = null
    error.value = ''
  }

  function useFilenameMeta(): void {
    Object.assign(form, filenameSuggestion.value)
    for (const key of ['code', 'edition', 'kind'] as const) manualFields.delete(key)
    useManualMeta()
  }

  function resetForm(): void {
    identificationRequest++
    manualFields.clear()
    Object.assign(form, emptyDocumentMeta(today))
    file.value = null
    preview.value = null
    identification.value = null
    identificationError.value = ''
    identificationChoice.value = null
    selectedType.value = null
    identifying.value = false
  }

  async function check(): Promise<void> {
    if (busy.value || locked() || !file.value || identifying.value || !identificationChoice.value)
      return
    if (selectedType.value && selectedType.value !== 'base' && form.amendsId === null) {
      error.value =
        'Выберите основной документ в поле «Изменение к документу». Если его нет, сначала добавьте основной PDF.'
      return
    }
    busy.value = true
    error.value = ''
    notice.value = ''
    try {
      preview.value = await timed('Проверка документа', () =>
        previewDocument(file.value!, { ...form }),
      )
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Не удалось проверить PDF.'
    } finally {
      busy.value = false
    }
  }

  const effectText = computed(() => {
    if (!preview.value) return ''
    const { status, replaces } = preview.value.effect
    if (status.kind === 'current')
      return replaces.length
        ? `Станет действующей версией вместо ${replaces.map((item) => `${normalizeDocumentCode(item.code)}-${item.edition}`).join(', ')}; прежняя останется в библиотеке с отметкой «заменён».`
        : 'Станет действующей версией этого документа.'
    if (status.kind === 'future')
      return `Будет действовать с ${status.from}; до этой даты действует прежняя версия.`
    if (status.kind === 'superseded')
      return 'Более новая версия уже есть: документ будет отмечен как заменённый.'
    if (status.kind === 'amendment')
      return status.inForce
        ? 'Изменение к стандарту, уже действует.'
        : 'Изменение к стандарту, ещё не введено.'
    return 'Дата введения и год версии не указаны: статус определить нельзя.'
  })

  async function add(): Promise<void> {
    if (busy.value || locked() || !file.value || !preview.value || preview.value.duplicate) return
    busy.value = true
    error.value = ''
    try {
      const result = await timed('Добавление документа', () =>
        applyDocument(file.value!, { ...form }, preview.value!.fingerprint),
      )
      notice.value = `${documentLabel(result.document)} добавлен в библиотеку. Резервная копия: ${result.backup}.`
      resetForm()
      await changed()
    } catch (cause) {
      preview.value = null
      error.value = `${cause instanceof Error ? cause.message : 'Не удалось добавить документ.'} Проверьте файл ещё раз.`
    } finally {
      busy.value = false
    }
  }
  return {
    file,
    form,
    preview,
    identification,
    identifying,
    identificationError,
    filenameSuggestion,
    identificationChoice,
    effectText,
    chooseFile,
    metaEdited,
    useCandidate,
    useManualMeta,
    useFilenameMeta,
    check,
    add,
  }
}
