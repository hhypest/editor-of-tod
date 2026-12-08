import { onMounted, onScopeDispose, ref, watch } from 'vue'
import { getPu66SchemeRecord, listPu66Cards, type Pu66ListEntry } from '../services/local-pu66'
import type { Pu66SchemeRecord } from '../domain/pu66-snapshot'

/** Owns the selection and registry requests for this creation form. */
export function useNewSchemeCard(
  form: { readonly locked?: boolean; readonly active?: boolean },
  clearFrontSource: () => void,
) {
  const cards = ref<Pu66ListEntry[]>([])
  const registry = ref<'loading' | 'ready' | 'empty' | 'unavailable'>('loading')
  const cardKey = ref('')
  const card = ref<Pu66SchemeRecord | null>(null)
  const error = ref('')
  const busy = ref(false)
  let listRequest = 0
  let cardRequest = 0
  let formVersion = 0

  async function loadCards() {
    const request = ++listRequest
    try {
      const list = await listPu66Cards()
      if (request !== listRequest) return
      cards.value = list
      registry.value = list.length ? 'ready' : 'empty'
    } catch {
      if (request !== listRequest) return
      cards.value = []
      registry.value = 'unavailable'
    }
    if (cardKey.value && !cards.value.some((entry) => entry.referenceId === cardKey.value))
      void chooseCard('')
  }

  async function chooseCard(key: string) {
    const request = ++cardRequest
    clearFrontSource()
    cardKey.value = key
    card.value = null
    error.value = ''
    busy.value = Boolean(key)
    if (!key) return
    try {
      const selected = await getPu66SchemeRecord(key)
      if (request === cardRequest) card.value = selected
    } catch (cause) {
      if (request === cardRequest)
        error.value = cause instanceof Error ? cause.message : 'Карточка не открылась.'
    } finally {
      if (request === cardRequest) busy.value = false
    }
  }

  async function createWithCard(
    validate: (selected: Pu66SchemeRecord) => void,
    create: (latest: Pu66SchemeRecord) => void,
  ) {
    if (busy.value || form.locked || form.active === false) return
    const selected = card.value
    if (!selected) {
      error.value =
        'Новую схему можно начать только с карточки ПУ-66 из локального реестра. Выберите карточку.'
      return
    }
    const request = ++cardRequest
    const startedIn = formVersion
    error.value = ''
    busy.value = true
    try {
      validate(selected)
      const latest = await getPu66SchemeRecord(selected.referenceId)
      if (request !== cardRequest) return
      if (formVersion !== startedIn) {
        error.value =
          'Создание проекта отменено: за время чтения карточки открыт другой раздел или проект.'
        return
      }
      if (latest.revision !== selected.revision || latest.updatedAt !== selected.updatedAt) {
        card.value = latest
        error.value = `Карточка обновлена до версии № ${latest.revision}. Проверьте данные и создайте проект ещё раз.`
        return
      }
      create(latest)
    } catch (cause) {
      if (request === cardRequest)
        error.value = cause instanceof Error ? cause.message : 'Не удалось создать проект.'
    } finally {
      if (request === cardRequest) busy.value = false
    }
  }
  watch(
    [() => form.locked, () => form.active],
    ([locked, active]) => {
      if (locked || active === false) formVersion++
    },
    { flush: 'sync' },
  )
  onMounted(loadCards)
  watch(
    () => form.active,
    (active, previous) => {
      if (active && previous === false) void loadCards()
    },
  )
  onScopeDispose(() => {
    listRequest++
    cardRequest++
  })
  return { cards, registry, cardKey, card, error, busy, loadCards, chooseCard, createWithCard }
}
