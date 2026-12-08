import { defineComponent } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { renderComponent } from '../../components/__tests__/test-renderer'
import { listPu66Cards, getPu66SchemeRecord, type Pu66ListEntry } from '../../services/local-pu66'
import { useNewSchemeCard } from '../useNewSchemeCard'

vi.mock('../../services/local-pu66', () => ({
  listPu66Cards: vi.fn(),
  getPu66SchemeRecord: vi.fn(),
}))
const entry: Pu66ListEntry = {
  referenceId: 'DEMO',
  location: '',
  roadName: '',
  section: '',
  station: '',
  revision: 1,
  verification: null,
}
const card = {
  referenceId: entry.referenceId,
  location: '',
  axisLabel: '',
  roadName: '',
  crossingWidthMetres: 8,
  crossingRoadLengthMetres: 30,
  revision: 1,
  updatedAt: '2026-10-25T00:00:00.000Z',
}

function mount() {
  let state!: ReturnType<typeof useNewSchemeCard>
  const clearFront = vi.fn()
  const { unmount } = renderComponent(
    defineComponent({
      setup() {
        state = useNewSchemeCard({ active: true }, clearFront)
        return () => null
      },
    }),
    {},
  )
  return { state, unmount, clearFront }
}
afterEach(() => vi.resetAllMocks())

it('keeps the selected card and manual front when an earlier list arrives empty', async () => {
  let finish!: (rows: Pu66ListEntry[]) => void
  const earlier = new Promise<Pu66ListEntry[]>((resolve) => {
    finish = resolve
  })
  vi.mocked(listPu66Cards).mockReturnValueOnce(earlier).mockResolvedValueOnce([entry])
  vi.mocked(getPu66SchemeRecord).mockResolvedValue(card)
  const { state, unmount, clearFront } = mount()
  await state.loadCards()
  await state.chooseCard(entry.referenceId)
  finish([])
  await earlier
  expect(state.registry.value).toBe('ready')
  expect(state.card.value).toEqual(card)
  expect(clearFront).toHaveBeenCalledTimes(1)
  unmount()
})

it('requires a new creation command after the pinned candidate changes revision', async () => {
  vi.mocked(listPu66Cards).mockResolvedValue([entry])
  const revised = { ...card, revision: 2, crossingRoadLengthMetres: 32 }
  vi.mocked(getPu66SchemeRecord).mockResolvedValueOnce(card).mockResolvedValue(revised)
  const { state, unmount } = mount()
  const validate = vi.fn()
  const create = vi.fn()
  await state.chooseCard(entry.referenceId)
  await state.createWithCard(validate, create)
  expect(validate).toHaveBeenCalledWith(card)
  expect(create).not.toHaveBeenCalled()
  expect(state.error.value).toContain('версии № 2')
  await state.createWithCard(validate, create)
  expect(validate).toHaveBeenLastCalledWith(revised)
  expect(create).toHaveBeenCalledExactlyOnceWith(revised)
  unmount()
})
