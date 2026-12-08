import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, nextTick } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderComponent } from '../../components/__tests__/test-renderer'
import type { loadSetupStatus, SetupRegistryStatus } from '../../services/setup-status'
import { useEditorNavigationStore } from '../../stores/editor-navigation'
import { useCatalogRefreshStore } from '../../stores/catalog-refresh'
import { usePu66StatusStore } from '../../stores/pu66-status'
import { useEditorBootstrap } from '../useEditorBootstrap'

const normative = vi.hoisted(() => vi.fn(async () => []))
vi.mock('../../services/local-normatives', () => ({ listParameterStates: normative }))
beforeEach(() => normative.mockClear())
afterEach(() => setActivePinia(undefined))

const empty = { cards: 0, signs: 0, projects: 0 }

function pendingStatus() {
  let resolve!: (status: SetupRegistryStatus) => void
  let reject!: (cause: unknown) => void
  const promise = new Promise<SetupRegistryStatus>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function mount(loadStatus: typeof loadSetupStatus) {
  const pinia = createPinia()
  let bootstrap!: ReturnType<typeof useEditorBootstrap>
  const ports = { loadStatus, isDeferred: () => false, defer: vi.fn() }
  const { unmount } = renderComponent(
    defineComponent({
      setup() {
        bootstrap = useEditorBootstrap(ports)
        return () => null
      },
    }),
    {},
    pinia,
  )
  return {
    bootstrap,
    unmount,
    catalogs: useCatalogRefreshStore(pinia),
    navigation: useEditorNavigationStore(pinia),
    pu66: usePu66StatusStore(pinia),
  }
}

it.each(['success', 'failure'])(
  'ignores a late registry %s after catalog invalidation',
  async (outcome) => {
    const old = pendingStatus()
    const load = vi
      .fn<typeof loadSetupStatus>()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ ...empty, cards: 2, projects: 1 })
    const { bootstrap, navigation, catalogs, pu66, unmount } = mount(load)
    catalogs.pu66Updated()
    catalogs.signsUpdated()
    await nextTick()
    await nextTick()
    expect(load).toHaveBeenCalledTimes(2)
    expect(pu66.version).toBe(1)
    expect(normative).toHaveBeenCalledTimes(2)
    load.mock.calls[0]![0]?.(true)
    if (outcome === 'success') old.resolve(empty)
    else old.reject(new Error('old response'))
    await nextTick()
    expect(navigation.projectTab).toBe('new')
    expect(bootstrap.setupStatus.value?.cards).toBe(2)
    expect(bootstrap.setupError.value).toBe('')
    expect(bootstrap.setupOpen.value).toBe(false)
    unmount()
  },
)

it('keeps projects accessible after a setup read fails and retries on return', async () => {
  const load = vi
    .fn<typeof loadSetupStatus>()
    .mockResolvedValueOnce(empty)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(empty)
  const { bootstrap, catalogs, navigation, unmount } = mount(load)
  await nextTick()
  await nextTick()
  expect(bootstrap.setupOpen.value).toBe(true)
  catalogs.pu66Updated()
  await nextTick()
  await nextTick()
  expect(bootstrap.setupOpen.value).toBe(false)
  expect(bootstrap.setupStatus.value).toBeNull()
  expect(bootstrap.setupError.value).toContain('Не удалось открыть реестры')
  expect(normative).toHaveBeenCalledTimes(1)
  navigation.activeView = 'registries'
  await nextTick()
  navigation.activeView = 'projects'
  await nextTick()
  await nextTick()
  expect(load).toHaveBeenCalledTimes(3)
  expect(normative).toHaveBeenCalledTimes(2)
  expect(bootstrap.setupError.value).toBe('')
  expect(bootstrap.setupOpen.value).toBe(false)
  bootstrap.openSetup()
  expect(bootstrap.setupOpen.value).toBe(true)
  unmount()
})

it('ignores a late project selection and setup result after the root is unmounted', async () => {
  const response = pendingStatus()
  const load = vi.fn<typeof loadSetupStatus>().mockReturnValue(response.promise)
  const { bootstrap, navigation, catalogs, unmount } = mount(load)
  unmount()
  load.mock.calls[0]![0]?.(true)
  response.resolve(empty)
  catalogs.pu66Updated()
  await nextTick()
  expect(load).toHaveBeenCalledTimes(1)
  expect(navigation.projectTab).toBe('new')
  expect(bootstrap.setupStatus.value).toBeNull()
  expect(bootstrap.setupOpen.value).toBe(false)
})
