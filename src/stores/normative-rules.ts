import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { PROTOTYPE_RULES, rulesFrom } from '../domain/normative-rules'
import type { ParameterState } from '../domain/parameter-state'
import { listParameterStates } from '../services/local-normatives'

/** One set of parameters and one in-flight reload per Vue app. */
export const useNormativeRulesStore = defineStore('normativeRules', () => {
  const states = ref<ParameterState[]>([])
  const loading = ref(false)
  const error = ref('')
  let request: Promise<void> | null = null
  let version = 0

  async function reload(): Promise<void> {
    if (request) return request
    loading.value = true
    request = (async () => {
      try {
        let started: number
        do {
          started = version
          try {
            const result = await listParameterStates()
            if (started === version) {
              states.value = result
              error.value = ''
            }
          } catch (cause) {
            if (started === version)
              error.value =
                cause instanceof Error ? cause.message : 'Нормативные параметры недоступны.'
          }
        } while (started !== version)
      } finally {
        loading.value = false
        request = null
      }
    })()
    return request
  }

  const rules = computed(() => (states.value.length ? rulesFrom(states.value) : PROTOTYPE_RULES))

  function invalidate() {
    version++
    return reload()
  }
  return { states, rules, loading, error, reload, invalidate }
})
