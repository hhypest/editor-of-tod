<script setup lang="ts">
import { textSizes, useAppearanceStore } from '../stores/appearance'
import UiButton from './UiButton.vue'
import UiSelectField from './UiSelectField.vue'
const appearance = useAppearanceStore()
const sizes = textSizes.map((value) => ({ value, label: value + ' %' }))
const palettes = [
  { value: 'forest', label: 'Лес' },
  { value: 'violet', label: 'Фиолетовая' },
] as const
const modes = [
  { value: 'system', label: 'По системе' },
  { value: 'light', label: 'Светлая' },
  { value: 'dark', label: 'Тёмная' },
] as const
</script>

<template>
  <UiButton popovertarget="appearance-panel">Оформление</UiButton>
  <section id="appearance-panel" popover aria-label="Оформление">
    <UiSelectField v-model="appearance.palette" label="Палитра" :options="palettes" />
    <UiSelectField v-model="appearance.brightness" label="Тема" :options="modes" />
    <UiSelectField v-model="appearance.textSize" label="Размер текста" :options="sizes" />
  </section>
</template>

<style scoped>
/* Keep the return point visible when the browser restores focus after Escape. */
[popovertarget]:focus {
  outline: 3px solid var(--color-focus);
  outline-offset: 2px;
}
[popover] {
  inset: 3.8rem clamp(0.7rem, 2vw, 2rem) auto auto;
  margin: 0;
  width: min(17rem, calc(100vw - 2rem));
  box-sizing: border-box;
  max-height: calc(100dvh - 5rem);
  overflow: auto;
  padding: 1rem;
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border-strong);
  border-radius: 0.65rem;
  box-shadow: 0 0.5rem 1.5rem rgb(0 0 0 / 16%);
}
[popover]:popover-open {
  display: grid;
  gap: 0.8rem;
}
</style>
