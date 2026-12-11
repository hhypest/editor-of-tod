<script setup lang="ts">
import { computed, ref } from 'vue'
import { draftNumber } from '../presentation/scheme-form'
import type { Scheme } from '../domain/model'
import { isTaperCone, placeTaperCones } from '../domain/taper-cones'

const props = defineProps<{ scheme: Scheme; locked: boolean }>()
const emit = defineEmits<{ apply: [scheme: Scheme] }>()
const step = ref('')
const error = ref('')
const count = computed(() => props.scheme.placements.filter(isTaperCone).length)
function place() {
  error.value = ''
  try {
    const next = placeTaperCones(props.scheme, draftNumber(step.value) ?? NaN)
    if (
      next !== props.scheme &&
      count.value &&
      !window.confirm(
        'Заменить конусы предыдущей расстановки, включая их ручные перемещения? Отдельно добавленные конусы сохранятся.',
      )
    )
      return
    if (next !== props.scheme) emit('apply', next)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось расставить конусы.'
  }
}
</script>
<template>
  <fieldset :disabled="locked">
    <legend>Конусы вдоль отвода</legend>
    <label>Шаг конусов, м <input v-model="step" inputmode="decimal" type="text" /></label>
    <button type="button" @click="place">
      {{ count ? 'Заменить ряд конусов' : 'Расставить конусы' }}
    </button>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="count" role="status">Конусов на отводах: {{ count }}.</p>
  </fieldset>
</template>
