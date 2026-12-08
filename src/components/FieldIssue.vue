<script setup lang="ts">
import { ref, shallowRef, useId, watchPostEffect } from 'vue'
const props = defineProps<{ message: string; field: string; view?: string }>()
const id = useId()
const marker = ref<HTMLElement>()
const label = shallowRef<HTMLElement | null>(null)
watchPostEffect((cleanup) => {
  // Stage changes replace the fieldset while the pending draft stays mounted.
  void props.view
  const control =
    props.message && props.field
      ? marker.value
          ?.closest('form')
          ?.querySelector<HTMLElement>(`[data-field="${CSS.escape(props.field)}"]`)
      : null
  label.value = control?.closest('label') ?? null
  if (!control) return
  // Keep the label's caption as its accessible name while the description is inside it.
  const caption =
    label.value?.querySelector('.caption')?.textContent ??
    Array.from(label.value?.childNodes ?? [])
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join(' ')
      .trim()
  const originalName = control.getAttribute('aria-label')
  const description = control.getAttribute('aria-describedby')
  if (caption && !originalName) control.setAttribute('aria-label', caption)
  control.setAttribute('aria-invalid', 'true')
  control.setAttribute('aria-describedby', [description, id].filter(Boolean).join(' '))
  cleanup(() => {
    control.removeAttribute('aria-invalid')
    if (caption && !originalName) control.removeAttribute('aria-label')
    if (description) control.setAttribute('aria-describedby', description)
    else control.removeAttribute('aria-describedby')
  })
})
</script>
<template>
  <span ref="marker"></span>
  <Teleport v-if="message" :to="label ?? 'body'" :disabled="!label">
    <span :id="id" class="field-issue" role="alert">{{ message }}</span>
  </Teleport>
</template>
<style scoped>
.field-issue {
  display: block;
  color: var(--color-danger-text);
}
</style>
