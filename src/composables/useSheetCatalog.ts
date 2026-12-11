import { computed, ref, watch } from 'vue'
import type { Scheme } from '../domain/model'
import type { SignSize } from '../domain/sheet'
import {
  type SignSummary,
  getSignMetadata,
  signImageUrl,
  listSigns,
  getSignCatalogSource,
} from '../services/local-signs'
import { listDocuments } from '../services/local-documents'
import { catalogEditionStatus, type DocumentRecord } from '../domain/normative-documents'
import { localCalendarDate } from '../domain/pu66-review'

export function useSheetCatalog(getScheme: () => Scheme) {
  const activeSigns = ref<SignSummary[]>([])
  const signSizes = ref<Map<string, SignSize>>(new Map())
  const brokenImages = ref<Set<string>>(new Set())
  const catalogState = ref<'loading' | 'ready' | 'partial' | 'unavailable'>('loading')
  const catalogSource = ref<{ documentCode: string; edition: string } | null>(null)
  const documents = ref<DocumentRecord[]>([])
  /** Версия знаков проекта (закреплённая или текущего каталога) против действующей в библиотеке. */
  const editionStatus = computed(() =>
    catalogEditionStatus(catalogSource.value, documents.value, localCalendarDate(new Date())),
  )
  let signLoadGeneration = 0
  async function loadSigns(): Promise<void> {
    const generation = ++signLoadGeneration
    const selectedScheme = getScheme()
    activeSigns.value = []
    catalogState.value = 'loading'
    signSizes.value = new Map()
    brokenImages.value = new Set()
    catalogSource.value = null
    try {
      const [list, currentCatalog, library] = await Promise.all([
        listSigns(),
        getSignCatalogSource(),
        listDocuments().catch(() => []),
      ])
      const sizes = new Map(
        list.map((sign) => [sign.code, { width: sign.width, height: sign.height }]),
      )
      const broken = new Set<string>()
      // Каждый закреплённый код получает размеры своей версии, включая активные коды.
      await Promise.all(
        Object.entries(selectedScheme.signImages.revisions).map(async ([code, revision]) => {
          sizes.delete(code)
          try {
            const metadata = await getSignMetadata(code, revision)
            sizes.set(code, { width: metadata.width, height: metadata.height })
          } catch {
            broken.add(code)
          }
        }),
      )
      if (generation !== signLoadGeneration) return
      activeSigns.value = list
      signSizes.value = sizes
      brokenImages.value = broken
      documents.value = library
      catalogSource.value = selectedScheme.signImages.catalog ?? currentCatalog
      catalogState.value = list.length === 2_000 ? 'partial' : 'ready'
    } catch {
      if (generation !== signLoadGeneration) return
      signSizes.value = new Map()
      catalogSource.value = null
      catalogState.value = 'unavailable'
    }
  }

  watch(() => JSON.stringify([getScheme().id, getScheme().signImages]), loadSigns, {
    immediate: true,
  })

  function signUrl(code: string): string | null {
    if (!signSizes.value.has(code) || brokenImages.value.has(code)) return null
    const revision = getScheme().signImages.revisions[code]
    return signImageUrl(code, revision)
  }

  function imageFailed(code: string): void {
    brokenImages.value = new Set([...brokenImages.value, code])
  }

  return {
    activeSigns,
    signSizes,
    brokenImages,
    catalogState,
    catalogSource,
    editionStatus,
    loadSigns,
    signUrl,
    imageFailed,
  }
}
