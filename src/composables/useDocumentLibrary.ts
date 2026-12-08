import { computed, onMounted, reactive, ref } from 'vue'
import {
  actualityCheckDue,
  catalogEditionStatus,
  documentLabel,
  documentStatuses,
  type DocumentMeta,
  type DocumentRecord,
} from '../domain/normative-documents'
import type * as api from '../services/local-documents'
import type { getSignCatalog as readCatalog, SignCatalog } from '../services/local-signs'
import { emptyDocumentMeta } from '../presentation/document-library'
export function useDocumentLibrary(
  {
    listDocuments,
    updateDocument,
    deleteDocument,
    getSignCatalog,
  }: Pick<typeof api, 'listDocuments' | 'updateDocument' | 'deleteDocument'> & {
    getSignCatalog: typeof readCatalog
  },
  today: string,
  changed: () => void,
  confirmRemoval: (doc: DocumentRecord) => boolean,
  locked: () => boolean,
) {
  const documents = ref<DocumentRecord[]>([])
  const catalog = ref<SignCatalog | null>(null)
  const busy = ref(false)
  const error = ref('')
  const notice = ref('')
  const editingId = ref<number | null>(null)
  const editForm = reactive<DocumentMeta>(emptyDocumentMeta(today))

  const statuses = computed(() => documentStatuses(documents.value, today))
  const baseDocuments = computed(() => documents.value.filter((item) => item.amendsId === null))
  const signsStatus = computed(() => catalogEditionStatus(catalog.value, documents.value, today))
  const checksDue = computed(() =>
    baseDocuments.value.filter(
      (document) =>
        statuses.value.get(document.id)?.kind === 'current' && actualityCheckDue(document, today),
    ),
  )
  async function load(): Promise<void> {
    busy.value = true
    error.value = ''
    try {
      const [list, current] = await Promise.all([listDocuments(), getSignCatalog()])
      documents.value = list
      catalog.value = current
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Библиотека документов недоступна.'
    } finally {
      busy.value = false
    }
  }
  onMounted(load)
  function startEdit(document: DocumentRecord): void {
    editingId.value = document.id
    const { code, edition, title, kind, effectiveFrom, amendsId, note, actualCheckedAt } = document
    Object.assign(editForm, {
      code,
      edition,
      title,
      kind,
      effectiveFrom,
      amendsId,
      note,
      actualCheckedAt,
    })
  }

  async function saveEdit(): Promise<void> {
    if (busy.value || locked() || editingId.value === null) return
    busy.value = true
    error.value = ''
    try {
      const updated = await updateDocument(editingId.value, { ...editForm })
      notice.value = `Сведения ${documentLabel(updated)} сохранены.`
      editingId.value = null
      changed()
      await load()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Не удалось сохранить сведения.'
    } finally {
      busy.value = false
    }
  }

  async function markChecked(document: DocumentRecord): Promise<void> {
    if (busy.value || locked()) return
    busy.value = true
    error.value = ''
    try {
      const { code, edition, title, kind, effectiveFrom, amendsId, note } = document
      await updateDocument(document.id, {
        code,
        edition,
        title,
        kind,
        effectiveFrom,
        amendsId,
        note,
        actualCheckedAt: today,
      })
      notice.value = `Актуальность ${documentLabel(document)} подтверждена на ${today}.`
      await load()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Не удалось записать проверку.'
    } finally {
      busy.value = false
    }
  }

  async function remove(document: DocumentRecord): Promise<void> {
    if (busy.value || locked() || !confirmRemoval(document)) return
    busy.value = true
    error.value = ''
    try {
      await deleteDocument(document.id)
      notice.value = `${documentLabel(document)} удалён из библиотеки.`
      changed()
      await load()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Не удалось удалить документ.'
    } finally {
      busy.value = false
    }
  }
  return {
    documents,
    baseDocuments,
    statuses,
    signsStatus,
    checksDue,
    busy,
    error,
    notice,
    load,
    editingId,
    editForm,
    startEdit,
    saveEdit,
    markChecked,
    remove,
  }
}
