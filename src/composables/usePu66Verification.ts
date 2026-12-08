import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import type * as api from '../services/local-pu66'
import type { Pu66Verification } from '../domain/pu66-review'
export function usePu66Verification(
  {
    listPu66Verifications,
    recordPu66Verification,
  }: Pick<typeof api, 'listPu66Verifications' | 'recordPu66Verification'>,
  crossings: Readonly<Ref<Awaited<ReturnType<typeof api.listPu66ImportSummaries>>>>,
  load: () => Promise<void>,
) {
  const error = ref('')
  const notice = ref('')
  const busy = ref(false)
  const verificationKey = ref('')
  const verifiedAt = ref('')
  const verifiedBy = ref('')
  const verificationHistory = ref<Pu66Verification[]>([])
  const historyBusy = ref(false)
  let historyRequest = 0
  const selectedCard = computed(() =>
    crossings.value.find((card) => card.referenceId === verificationKey.value),
  )
  async function saveVerification(): Promise<void> {
    if (busy.value || !selectedCard.value || !verifiedAt.value || !verifiedBy.value.trim()) return
    busy.value = true
    error.value = ''
    notice.value = ''
    try {
      await recordPu66Verification(selectedCard.value.referenceId, {
        expectedRevision: selectedCard.value.revision,
        verifiedAt: verifiedAt.value,
        verifiedBy: verifiedBy.value,
      })
      await load()
      await loadVerificationHistory(verificationKey.value)
      notice.value = 'Результат сверки записан для выбранной версии ПУ-66.'
      verifiedAt.value = ''
      verifiedBy.value = ''
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Не удалось записать сверку.'
    } finally {
      busy.value = false
    }
  }

  async function loadVerificationHistory(key: string): Promise<void> {
    const request = ++historyRequest
    verificationHistory.value = []
    historyBusy.value = !!key
    if (!key) return
    try {
      const history = await listPu66Verifications(key)
      if (request === historyRequest) verificationHistory.value = history
    } catch (cause) {
      if (request === historyRequest)
        error.value =
          cause instanceof Error ? cause.message : 'Не удалось прочитать историю сверок.'
    } finally {
      if (request === historyRequest) historyBusy.value = false
    }
  }

  watch(verificationKey, loadVerificationHistory)
  onScopeDispose(() => {
    historyRequest++
  })
  return {
    error,
    notice,
    busy,
    selectedCard,
    verificationKey,
    verifiedAt,
    verifiedBy,
    verificationHistory,
    historyBusy,
    saveVerification,
  }
}
