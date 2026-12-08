import { computed, onScopeDispose, ref, watch } from 'vue'
import { getPu66Norms } from '../services/local-normatives'
import type { Pu66Norms } from '../domain/pu66-norms'

export function usePinnedPu66Norms(props: {
  readonly referenceId: string
  readonly pinnedRevision: number
}) {
  const norms = ref<Pu66Norms | null>(null)
  const error = ref('')
  const loading = ref(false)
  let loadGeneration = 0

  async function load(): Promise<void> {
    const generation = ++loadGeneration
    const referenceId = props.referenceId
    norms.value = null
    loading.value = true
    error.value = ''
    try {
      const selected = await getPu66Norms(referenceId)
      if (generation !== loadGeneration || referenceId !== props.referenceId) return
      norms.value = selected
      if (!norms.value) error.value = 'Карточки нет в локальной базе: сведения ПУ-66 недоступны.'
    } catch (cause) {
      if (generation !== loadGeneration) return
      error.value = cause instanceof Error ? cause.message : 'Не удалось прочитать карточку ПУ-66.'
    } finally {
      if (generation === loadGeneration) loading.value = false
    }
  }
  watch([() => props.referenceId, () => props.pinnedRevision], load, { immediate: true })
  onScopeDispose(() => {
    loadGeneration++
  })
  const matchesPinned = computed(
    () =>
      norms.value?.referenceId === props.referenceId &&
      norms.value?.revision === props.pinnedRevision,
  )

  return { norms, error, loading, matchesPinned }
}
