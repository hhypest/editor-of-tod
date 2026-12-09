<script setup lang="ts">
import { computed, inject } from 'vue'
import { findHelpSection, openBlockHelp } from '../help/context-help'
const props = defineProps<{ section: string }>()
const article = computed(() => findHelpSection(props.section))
const open = inject(openBlockHelp, undefined)
function follow(event: MouseEvent) {
  if (!open || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  event.preventDefault()
  open(props.section, event.currentTarget as HTMLElement)
}
</script>
<template>
  <a
    v-if="article"
    class="block-help"
    :href="'#help-' + section"
    aria-haspopup="dialog"
    :aria-label="'Справка — ' + article.title"
    :title="article.title"
    @click="follow"
    >?</a
  >
</template>
<style scoped>
.block-help {
  float: inline-end;
  display: inline-grid;
  place-items: center;
  width: 1.65rem;
  height: 1.65rem;
  margin-inline-start: 0.5rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
  color: var(--color-primary);
  background: var(--color-surface);
  font-weight: 700;
  text-decoration: none;
  line-height: 1;
}
.block-help:hover,
.block-help:focus-visible {
  background: var(--color-primary-surface);
}
@media print {
  .block-help {
    display: none;
  }
}
</style>
