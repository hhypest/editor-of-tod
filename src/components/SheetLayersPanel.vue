<script setup lang="ts">
import { layerNames, type SheetLayers } from '../presentation/sheet-layers'
const layers = defineModel<SheetLayers>({ required: true })
defineProps<{ disabled: boolean }>()
</script>
<template>
  <details class="layers">
    <summary>Слои листа</summary>
    <p>Видимость относится к рабочему листу. Для печати и PNG используются все слои.</p>
    <fieldset v-for="(name, key) in layerNames" :key="key" :disabled="disabled">
      <legend>{{ name }}</legend>
      <label
        ><input
          v-model="layers[key].visible"
          type="checkbox"
          :aria-label="'Показывать слой «' + name + '»'"
        />
        Показывать</label
      >
      <label
        ><input
          v-model="layers[key].locked"
          type="checkbox"
          :aria-label="'Заблокировать слой «' + name + '»'"
        />
        Заблокировать</label
      >
    </fieldset>
  </details>
</template>
<style scoped>
.layers {
  margin-block: 0.75rem;
}
.layers fieldset {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin: 0.25rem;
}
.layers label {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}
</style>
