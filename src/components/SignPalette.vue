<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { computed, ref, watch } from 'vue'
import { signImageUrl, type SignSummary } from '../services/local-signs'
import { signNames } from '../presentation/sign-names'

const props = defineProps<{
  signs: SignSummary[]
  locked?: boolean
  draggable?: boolean
  unavailable?: boolean
  headingTag?: 'h3' | 'h4'
}>()
const emit = defineEmits<{
  choose: [code: string]
  drag: [code: string | null]
}>()
const query = ref('')
const limit = ref(12)
const normalize = (text: string) => text.toLowerCase().replaceAll('ё', 'е')
const entries = computed(() =>
  props.signs.map((sign) => {
    const [base, ...suffix] = sign.code.split('_')
    const title = signNames[base!] ?? 'Название не указано'
    const variant = suffix
      .map((part) =>
        part === 'ж' ? 'жёлтый фон' : /^v\d+$/.test(part) ? 'вариант ' + part.slice(1) : part,
      )
      .join(', ')
    const label = variant ? title + ' · ' + variant : title
    return { ...sign, label, search: normalize(sign.code + ' ' + label) }
  }),
)
const matches = computed(() => {
  const words = normalize(query.value.trim()).split(/\s+/)
  return entries.value.filter((sign) => words.every((word) => sign.search.includes(word)))
})
watch(query, () => {
  limit.value = 12
})
function start(event: DragEvent, code: string) {
  if (!props.draggable || props.locked || !event.dataTransfer) return
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData('application/x-tod-sign', code)
  emit('drag', code)
}
</script>
<template>
  <section
    class="sign-palette"
    aria-label="Палитра знаков"
    @input.stop
    @change.stop
    @keydown.enter.stop
  >
    <HelpLink section="stage-objects" />
    <component :is="headingTag ?? 'h3'" class="palette-heading"
      >Добавить из локального каталога</component
    >
    <slot />
    <label
      >Поиск по названию или коду
      <input v-model="query" type="search" placeholder="Например, дорожные работы или 1.25" />
    </label>
    <p v-if="unavailable" role="status">Не удалось прочитать локальный каталог знаков.</p>
    <p v-else-if="!signs.length" role="status">
      В локальной базе пока нет знаков. Загрузите каталог в реестрах.
    </p>
    <p v-else-if="!matches.length" role="status">Совпадений нет. Измените название или код.</p>
    <!-- The sign buttons are the tab stops, including in browsers that focus scroll containers. -->
    <div v-else class="sign-results" tabindex="-1">
      <button
        v-for="sign in matches.slice(0, limit)"
        :key="sign.code"
        type="button"
        :disabled="locked"
        :draggable="draggable && !locked"
        @dragstart="start($event, sign.code)"
        @dragend="emit('drag', null)"
        @click="emit('choose', sign.code)"
      >
        <img
          :src="signImageUrl(sign.code, sign.revision)"
          alt=""
          draggable="false"
          loading="lazy"
        />
        <span
          >{{ sign.label }}<small>{{ sign.code }}</small></span
        >
      </button>
    </div>
    <button v-if="matches.length > limit" type="button" @click="limit += 12">
      Показать ещё ({{ matches.length - limit }})
    </button>
  </section>
</template>
<style scoped>
.sign-palette {
  margin-block: 1rem;
  padding: 0.8rem;
  background: var(--color-surface-muted);
  border-radius: 0.45rem;
}
.palette-heading {
  margin: 0 0 0.7rem;
}
label {
  display: grid;
  gap: 0.25rem;
  font-weight: 600;
}
input {
  width: 100%;
  padding: 0.5rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
}
.sign-results {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 11rem), 1fr));
  gap: 0.45rem;
  max-height: 13rem;
  overflow: auto;
  margin: 0.55rem 0;
  padding: 0.2rem;
}
button {
  font: inherit;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.4rem;
  padding: 0.45rem;
  background: var(--color-surface);
  color: var(--color-text);
  cursor: pointer;
}
.sign-results button {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  text-align: left;
  font-size: 0.85rem;
  overflow-wrap: anywhere;
}
button[draggable='true'] {
  cursor: grab;
}
button:disabled {
  opacity: 0.6;
}
button:focus-visible,
input:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 1px;
}
img {
  flex: none;
  width: 2.8rem;
  height: 2.8rem;
  object-fit: contain;
  background: white;
}
small {
  display: block;
  color: var(--color-text-muted);
}
</style>
