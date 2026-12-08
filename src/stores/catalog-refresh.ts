import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useNormativeRulesStore } from './normative-rules'
import { usePu66StatusStore } from './pu66-status'

/** Refresh counters shared by registries, editors, setup and sheet previews. */
export const useCatalogRefreshStore = defineStore('catalogRefresh', () => {
  const signCatalogVersion = ref(0)
  const pu66CatalogVersion = ref(0)
  const normative = useNormativeRulesStore()
  const pu66 = usePu66StatusStore()

  function signsUpdated() {
    signCatalogVersion.value++
    void normative.invalidate()
  }
  function pu66Updated() {
    pu66CatalogVersion.value++
    pu66.invalidate()
  }
  return { signCatalogVersion, pu66CatalogVersion, signsUpdated, pu66Updated }
})
