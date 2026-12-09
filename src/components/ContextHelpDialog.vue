<script setup lang="ts">
import { nextTick, onMounted, onScopeDispose, ref } from 'vue'
import { findHelpSection } from '../help/context-help'
import type { HelpSection } from '../help/help-content'
import UiButton from './UiButton.vue'
import HelpArticle from './HelpArticle.vue'
const article = ref<HelpSection>()
const dialog = ref<HTMLDialogElement>()
let opener: HTMLElement | undefined
async function show(id: string, trigger?: HTMLElement) {
  const section = findHelpSection(id)
  if (!section) return
  opener = trigger
  article.value = section
  await nextTick()
  if (dialog.value && !dialog.value.open) dialog.value.showModal()
}
defineExpose({ show })
function openFragment() {
  const hash = window.location.hash
  if (hash.startsWith('#help-')) void show(hash.slice(6))
}
onMounted(() => {
  openFragment()
  window.addEventListener('hashchange', openFragment)
})
onScopeDispose(() => window.removeEventListener('hashchange', openFragment))
function closed() {
  article.value = undefined
  opener?.focus({ preventScroll: true })
  opener = undefined
}
</script>
<template>
  <dialog
    v-if="article"
    ref="dialog"
    :aria-label="article.title"
    class="context-help"
    @close="closed"
  >
    <header>
      <span>Справка</span>
      <UiButton autofocus @click="dialog?.close()">Закрыть справку</UiButton>
    </header>
    <HelpArticle :section="article" />
  </dialog>
</template>
<style scoped>
.context-help {
  box-sizing: border-box;
  width: min(45rem, calc(100% - 2rem));
  max-height: 85vh;
  padding: 0;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.6rem;
  color: var(--color-text);
  background: var(--color-surface);
}
.context-help::backdrop {
  background: rgb(0 0 0 / 45%);
}
header {
  position: sticky;
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.7rem 1rem;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}
.context-help :deep(.help-section) {
  border: 0;
}
@media print {
  .context-help {
    display: none;
  }
}
</style>
