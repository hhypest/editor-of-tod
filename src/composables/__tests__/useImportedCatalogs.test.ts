import { defineComponent, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { renderComponent } from '../../components/__tests__/test-renderer'
import type { SignSummary } from '../../services/local-signs'
import { useImportedCatalogs } from '../useImportedCatalogs'

it('reloads once after a successful command and ignores the earlier catalog response', async () => {
  const key = ref(0)
  let release!: (rows: SignSummary[]) => void
  const earlier = new Promise<SignSummary[]>((resolve) => {
    release = resolve
  })
  const sign = { code: '1.25', revision: 2, width: 8, height: 8 }
  const ports = {
    listPu66ImportSummaries: vi.fn(async () => []),
    listDocuments: vi.fn(async () => []),
    listSigns: vi.fn(async () => [sign]).mockReturnValueOnce(earlier),
    getSignCatalog: vi.fn(async () => null),
  }
  let catalogs!: ReturnType<typeof useImportedCatalogs>
  const { unmount } = renderComponent(
    defineComponent({
      setup() {
        catalogs = useImportedCatalogs(ports, () => key.value)
        return () => null
      },
    }),
    {},
  )
  await catalogs.afterChange(() => {
    key.value++
  })
  expect(catalogs.signs.value).toEqual([sign])
  for (const read of Object.values(ports)) expect(read).toHaveBeenCalledTimes(2)
  release([])
  await earlier
  await Promise.resolve()
  expect(catalogs.signs.value).toEqual([sign])
  expect(catalogs.loading.value).toBe(false)
  unmount()
})
