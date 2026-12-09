<script setup lang="ts">
import { onScopeDispose, ref, useId } from 'vue'
import { termMeaning, type SchemeTerm } from '../help/scheme-terms'
defineProps<{ term: SchemeTerm }>()
const id = useId()
const trigger = ref<HTMLElement>()
const tip = ref<HTMLElement>()
function position() {
  if (!trigger.value || !tip.value) return
  const anchor = trigger.value.getBoundingClientRect()
  const box = tip.value.getBoundingClientRect()
  const left = Math.max(
    4,
    Math.min(anchor.left, document.documentElement.clientWidth - box.width - 4),
  )
  const top =
    anchor.bottom + box.height <= window.innerHeight
      ? anchor.bottom
      : Math.max(0, anchor.top - box.height)
  tip.value.style.left = left + 'px'
  tip.value.style.top = top + 'px'
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape') hide()
}
function show() {
  if (!tip.value || tip.value.matches(':popover-open')) return
  tip.value.showPopover()
  position()
  document.addEventListener('keydown', escape)
  window.addEventListener('resize', position)
  window.addEventListener('scroll', position, true)
}
function hide() {
  if (!tip.value?.matches(':popover-open')) return
  tip.value.hidePopover()
  removeListeners()
}
function removeListeners() {
  document.removeEventListener('keydown', escape)
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', position, true)
}
function leave(event: MouseEvent) {
  if (trigger.value === document.activeElement) return
  if (
    event.relatedTarget instanceof Node &&
    (tip.value?.contains(event.relatedTarget) || trigger.value?.contains(event.relatedTarget))
  )
    return
  hide()
}
onScopeDispose(() => {
  if (typeof document !== 'undefined') removeListeners()
})
</script>
<template>
  <span
    ref="trigger"
    class="term-hint"
    tabindex="0"
    :aria-describedby="id"
    @mouseenter="show"
    @mouseleave="leave"
    @focus="show"
    @blur="hide"
    @click="show"
    ><slot
  /></span>
  <Teleport to="body"
    ><span
      ref="tip"
      :id="id"
      class="term-definition"
      role="tooltip"
      popover="manual"
      @mouseleave="leave"
      >{{ termMeaning(term) }}</span
    ></Teleport
  >
</template>
<style scoped>
.term-hint {
  text-decoration: underline dotted var(--color-primary);
  text-underline-offset: 0.2em;
  cursor: help;
}
.term-definition {
  box-sizing: border-box;
  position: fixed;
  inset: auto;
  margin: 0;
  max-width: min(23rem, calc(100vw - 8px));
  padding: 0.45rem 0.7rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  background: var(--color-surface);
  color: var(--color-text);
  font: normal 1rem/1.45 system-ui;
  text-align: start;
}
@media print {
  .term-hint {
    text-decoration: none;
  }
  .term-definition {
    display: none;
  }
}
</style>
