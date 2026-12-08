<script setup lang="ts">
defineProps<{ primary?: boolean }>()
</script>

<template>
  <button type="button" class="ui-button" :class="{ 'ui-primary': primary }"><slot /></button>
</template>

<style scoped>
.ui-button {
  border: 1px solid var(--color-border-strong);
  border-radius: 0.48rem;
  padding: 0.55rem 0.85rem;
  font: inherit;
  font-weight: 650;
  background: var(--color-surface);
  color: var(--color-primary);
  cursor: pointer;
}
.ui-button:hover:not(:disabled) {
  background: var(--color-primary-surface);
}
.ui-primary {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-on-primary);
}
.ui-primary:hover:not(:disabled) {
  background: var(--color-primary-hover);
}
.ui-button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
