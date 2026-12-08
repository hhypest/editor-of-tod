import { nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'
import type { listPu66ImportSummaries } from '../services/local-pu66'
import type { listSigns, getSignCatalog, SignCatalog, SignSummary } from '../services/local-signs'
import type { listDocuments } from '../services/local-documents'
import type { DocumentRecord } from '../domain/normative-documents'

export function useImportedCatalogs(
  ports: {
    listPu66ImportSummaries: typeof listPu66ImportSummaries
    listSigns: typeof listSigns
    getSignCatalog: typeof getSignCatalog
    listDocuments: typeof listDocuments
  },
  refreshKey: () => number | undefined,
) {
  const signs = ref<SignSummary[]>([])
  const crossings = ref<Awaited<ReturnType<typeof listPu66ImportSummaries>>>([])
  const documents = ref<DocumentRecord[]>([])
  const signCatalog = ref<SignCatalog | null>(null)
  const loading = ref(false)
  const error = ref('')
  let generation = 0
  let pending: Promise<void>
  async function read(request: number) {
    loading.value = true
    error.value = ''
    try {
      const [cards, signRows, catalog, library] = await Promise.all([
        ports.listPu66ImportSummaries(),
        ports.listSigns(),
        ports.getSignCatalog(),
        ports.listDocuments(),
      ])
      if (request !== generation) return
      documents.value = library
      crossings.value = cards
      signs.value = signRows
      signCatalog.value = catalog
    } catch (cause) {
      if (request === generation)
        error.value = cause instanceof Error ? cause.message : 'Локальный каталог недоступен.'
    } finally {
      if (request === generation) loading.value = false
    }
  }
  function load() {
    pending = read(++generation)
    return pending
  }
  async function afterChange(notify: () => void) {
    // The host normally changes refreshKey in response to the event.
    const before = generation
    notify()
    await nextTick()
    if (before === generation) await load()
    else await pending
  }
  onMounted(load)
  watch(refreshKey, load)
  onScopeDispose(() => {
    generation++
  })
  return { crossings, signs, documents, signCatalog, loading, error, load, afterChange }
}
