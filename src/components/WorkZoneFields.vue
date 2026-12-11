<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import TermHint from './TermHint.vue'
import type { SchemeDetailsDraft } from '../domain/edit-details'
import { templateLabel } from '../domain/registry'
const props = defineProps<{ code: 'b33' | 'b34'; locked?: boolean }>()
const zone = defineModel<SchemeDetailsDraft['parameters']['workZones']['b34']>({ required: true })
const emit = defineEmits<{ edited: []; manualFront: [] }>()
function addZone() {
  if (props.locked || zone.value) return
  zone.value = {
    taperMetres: '',
    bufferMetres: '',
    workMetres: '',
    labels: { taper: '', buffer: '', work: '' },
  }
  emit('edited')
}
</script>
<template>
  <fieldset :disabled="locked">
    <HelpLink section="stage-geometry" />
    <h3>Зона {{ templateLabel(code) }}</h3>
    <button v-if="!zone" type="button" :disabled="locked" @click="addZone">
      Добавить размеры {{ templateLabel(code) }}
    </button>
    <div v-else class="fields compact">
      <label
        ><TermHint term="taper">Отвод, м</TermHint>
        <input
          v-model="zone.taperMetres"
          :data-field="`parameters.workZones.${code}.taperMetres`"
          type="text"
          inputmode="decimal"
      /></label>
      <label
        ><TermHint term="buffer">Буфер, м</TermHint>
        <input
          v-model="zone.bufferMetres"
          :data-field="`parameters.workZones.${code}.bufferMetres`"
          type="text"
          inputmode="decimal"
      /></label>
      <label
        ><TermHint term="front">Фронт работ, м</TermHint>
        <input
          v-model="zone.workMetres"
          :data-field="`parameters.workZones.${code}.workMetres`"
          @input="emit('manualFront')"
          type="text"
          inputmode="decimal"
      /></label>
      <label
        >Подпись отвода
        <input
          v-model="zone.labels.taper"
          :data-field="`parameters.workZones.${code}.labels.taper`"
          type="text"
      /></label>
      <label
        >Подпись буфера
        <input
          v-model="zone.labels.buffer"
          :data-field="`parameters.workZones.${code}.labels.buffer`"
          type="text"
      /></label>
      <label
        >Подпись фронта
        <input
          v-model="zone.labels.work"
          :data-field="`parameters.workZones.${code}.labels.work`"
          type="text"
      /></label>
    </div>
    <slot />
  </fieldset>
</template>
<style scoped src="../styles/scheme-details-fields.css" />
<style scoped>
.fields.compact {
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
}
</style>
