import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { firstRunPorts, type SetupRegistryStatus } from '../services/setup-status'
import { firstRunStatus, setupComplete } from '../presentation/first-run'
import { useNormativeRulesStore } from '../stores/normative-rules'
import { useCatalogRefreshStore } from '../stores/catalog-refresh'
import { useEditorNavigationStore } from '../stores/editor-navigation'
import { useProjectDocumentStore } from '../stores/project-document'
import { useProjectSessionUiStore } from '../stores/project-session-ui'

interface EditorBootstrapPorts {
  loadStatus(onProjects?: (available: boolean) => void): Promise<SetupRegistryStatus>
  isDeferred(): boolean
  defer(): void
}

/** Mount once with the editor shell. Storage and registry access are replaceable per window. */
export function useEditorBootstrap(ports: EditorBootstrapPorts = firstRunPorts) {
  const navigation = useEditorNavigationStore()
  const document = useProjectDocumentStore()
  const sessionUi = useProjectSessionUiStore()
  const normative = useNormativeRulesStore()
  const { signCatalogVersion, pu66CatalogVersion } = storeToRefs(useCatalogRefreshStore())
  const registry = ref<SetupRegistryStatus | null>(null)
  const setupStatus = computed(
    () => registry.value && firstRunStatus(registry.value, normative.states, normative.error),
  )
  const setupOpen = ref(false)
  const setupError = ref('')
  let request = 0
  let initialTabPending = true
  let startupChecked = false

  async function refresh() {
    const current = ++request
    try {
      const status = await ports.loadStatus(
        initialTabPending
          ? (available) => {
              if (current !== request) return
              initialTabPending = false
              if (available && !navigation.projectTabChosen) navigation.projectTab = 'local'
            }
          : undefined,
      )
      if (current !== request) return
      registry.value = status
      setupError.value = ''
    } catch {
      if (current !== request) return
      registry.value = null
      setupOpen.value = false
      setupError.value =
        'Не удалось открыть реестры на этом компьютере. Перезапустите программу и повторите действие.'
    }
  }
  watch([setupStatus, () => normative.loading], ([status, loading]) => {
    if (!status || loading || startupChecked) return
    startupChecked = true
    if (
      !setupComplete(status) &&
      !document.imported &&
      !registry.value?.projects &&
      !ports.isDeferred()
    )
      setupOpen.value = true
  })
  onMounted(() => {
    void refresh()
    void normative.reload()
  })
  watch(
    [() => navigation.activeView, signCatalogVersion, pu66CatalogVersion],
    ([view, signs, cards], [previous, oldSigns, oldCards]) => {
      const returning = view === 'projects' && view !== previous
      if (returning || signs !== oldSigns || cards !== oldCards) void refresh()
      if (returning && signs === oldSigns) void normative.invalidate()
    },
  )
  onScopeDispose(() => {
    request++
  })

  function openSetup() {
    if (setupStatus.value && !document.editorDirty && !sessionUi.localBusy) setupOpen.value = true
  }
  function closeSetup() {
    setupOpen.value = false
    ports.defer()
  }
  return { setupStatus, setupError, setupOpen, openSetup, closeSetup }
}
