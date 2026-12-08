<script setup lang="ts" generic="T extends string">
import { useId } from 'vue'
defineProps<{ label: string; options: ReadonlyArray<{ value: T; label: string }> }>()
const value = defineModel<T>({ required: true })
const id = useId()
</script>

<template>
  <div class="select-field">
    <label :for="id">{{ label }}</label>
    <select :id="id" v-model="value">
      <option v-for="option in options" :key="option.value" :value="option.value">
        {{ option.label }}
      </option>
    </select>
  </div>
</template>

<style scoped>
.select-field {
  display: grid;
  gap: 0.35rem;
  font-size: 0.85rem;
  font-weight: 650;
}
select {
  min-width: 0;
  width: 100%;
  padding: 0.5rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.4rem;
  font: inherit;
}
</style>
