<script setup lang="ts">
defineProps<{ label: string }>()
</script>

<template>
  <div class="tabs" role="group" :aria-label="label"><slot /></div>
</template>

<style scoped>
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  padding: 0.25rem 0 1rem;
}
.tabs :slotted(button) {
  background: transparent;
  border: 1px solid var(--color-border-strong);
  font-size: 0.86rem;
}
.tabs :slotted(button[aria-pressed='true']) {
  box-shadow: inset 0 -2px var(--color-primary);
  background: var(--color-primary-surface);
  border-color: var(--color-border-strong);
  color: var(--color-primary);
}
</style>
