import { computed, ref, watch } from 'vue'
import type { DocumentRecord } from '../domain/normative-documents'
import { localCalendarDate } from '../domain/pu66-review'
import { signDocumentOptions } from '../presentation/sign-documents'
import type * as api from '../services/local-signs'
import type { PdfSignImage, PdfSignPlan, PdfSignOverrides } from '../services/local-signs'
import { timed } from '../services/diagnostics'
export function usePdfSignImport(
  { previewPdfSigns, applyPdfSigns }: Pick<typeof api, 'previewPdfSigns' | 'applyPdfSigns'>,
  props: { readonly documents: readonly DocumentRecord[]; readonly locked: boolean },
  applied: () => void,
) {
  const today = localCalendarDate(new Date())
  const candidates = computed(() => signDocumentOptions(props.documents, today))
  const documentId = ref<number | ''>('')
  watch(
    candidates,
    (list) => {
      if (documentId.value !== '' && list.some((item) => item.document.id === documentId.value))
        return
      documentId.value = list[0]?.document.id ?? ''
    },
    { immediate: true },
  )

  const plan = ref<PdfSignPlan | null>(null)
  /** Исправления, по которым построен текущий план. */
  const planned = ref<PdfSignOverrides>({})
  /** Исправления в полях: номер знака или null — не включать изображение. */
  const edits = ref<PdfSignOverrides>({})
  const busy = ref(false)
  const error = ref('')
  const notice = ref('')
  const filter = ref<'attention' | 'all'>('attention')
  const stale = computed(
    () => JSON.stringify(sorted(edits.value)) !== JSON.stringify(sorted(planned.value)),
  )

  function sorted(overrides: PdfSignOverrides): Array<[string, string | null]> {
    return Object.entries(overrides).sort(([a], [b]) => a.localeCompare(b))
  }

  function reset(): void {
    plan.value = null
    planned.value = {}
    edits.value = {}
    error.value = ''
  }

  let sourceVersion = 0
  watch(
    documentId,
    () => {
      sourceVersion++
      reset()
      notice.value = ''
    },
    { flush: 'sync' },
  )

  async function preview(): Promise<void> {
    if (busy.value || documentId.value === '' || props.locked) return
    busy.value = true
    error.value = ''
    notice.value = ''
    const version = sourceVersion
    const overrides = { ...edits.value }
    const id = documentId.value
    try {
      const result = await timed('Извлечение знаков из ГОСТ', () => previewPdfSigns(id, overrides))
      if (version !== sourceVersion) return
      plan.value = result
      planned.value = overrides
      if (!plan.value.images.some(needsAttention)) filter.value = 'all'
    } catch (cause) {
      if (version !== sourceVersion) return
      plan.value = null
      error.value = cause instanceof Error ? cause.message : 'Не удалось извлечь знаки из ГОСТ.'
    } finally {
      busy.value = false
    }
  }
  async function apply(): Promise<void> {
    if (
      busy.value ||
      !plan.value ||
      documentId.value === '' ||
      props.locked ||
      stale.value ||
      unresolved.value.length
    )
      return
    busy.value = true
    error.value = ''
    const id = documentId.value
    const version = sourceVersion
    const fingerprint = plan.value.fingerprint
    try {
      const result = await timed('Запись каталога знаков из PDF', () =>
        applyPdfSigns(id, planned.value, fingerprint),
      )
      applied()
      if (version !== sourceVersion) return
      reset()
      notice.value = `Каталог знаков записан по ${result.source.documentCode}-${result.source.edition}: новых ${result.added}, изменено изображений ${result.changedCodes.length}, сменилась только версия источника у ${result.relabelled}, исключено из текущего набора ${result.retired}. ${result.backup ? `Резервная копия: private-data/backups/${result.backup}.` : 'Изменений нет.'}`
    } catch (cause) {
      if (version !== sourceVersion) return
      plan.value = null
      error.value = `${cause instanceof Error ? cause.message : 'Не удалось записать каталог.'} Повторите просмотр перед записью.`
    } finally {
      busy.value = false
    }
  }

  function needsAttention(image: PdfSignImage): boolean {
    return image.reason !== 'detected' || /_v\d+$/.test(image.code ?? '') || image.example
  }
  const unresolved = computed(
    () => plan.value?.images.filter((image) => image.reason === 'no-label') ?? [],
  )
  return {
    documentId,
    candidates,
    plan,
    edits,
    busy,
    error,
    notice,
    filter,
    needsAttention,
    stale,
    unresolved,
    preview,
    apply,
  }
}
