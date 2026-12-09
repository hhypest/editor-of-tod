<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { helpSections, searchHelp, type HelpSection } from '../help/help-content'
import HelpArticle from './HelpArticle.vue'

const props = defineProps<{
  /** Раздел, который нужно показать при открытии справки. */
  section: string | null
  /** Меняется при каждом открытии справки, чтобы прокрутить к разделу повторно. */
  openKey: number
}>()

const query = ref('')
const found = computed(() => searchHelp(query.value))
const groups = computed(() => {
  const result: Array<{ name: string; sections: HelpSection[] }> = []
  for (const section of helpSections) {
    const group = result.find((item) => item.name === section.group)
    if (group) group.sections.push(section)
    else result.push({ name: section.group, sections: [section] })
  }
  return result
})
const current = ref<string | null>(null)

async function show(id: string): Promise<void> {
  current.value = id
  await nextTick()
  document.getElementById(`help-${id}`)?.scrollIntoView({ block: 'start' })
}

function choose(id: string): void {
  // Раздел может быть скрыт поиском: оглавление показывает его независимо от запроса.
  if (!found.value.some((section) => section.id === id)) query.value = ''
  void show(id)
}

watch(
  () => [props.section, props.openKey] as const,
  ([section]) => {
    if (section) void show(section)
  },
  { immediate: true },
)
</script>

<template>
  <section class="view help" aria-labelledby="help-heading">
    <div class="view-heading">
      <p class="eyebrow">Отдельный раздел</p>
      <h1 id="help-heading">Справка</h1>
      <p>
        Как пользоваться редактором: от первой настройки реестров до печати листа. Кнопка «Справка»
        в верхней панели открывает раздел по текущему экрану.
      </p>
    </div>
    <div class="help-layout">
      <nav class="toc" aria-label="Оглавление справки">
        <label class="search"
          >Поиск по справке
          <input v-model="query" type="search" placeholder="Например, PNG или сверка" />
        </label>
        <div v-for="group in groups" :key="group.name" class="toc-group">
          <p>{{ group.name }}</p>
          <ul>
            <li v-for="section in group.sections" :key="section.id">
              <button
                type="button"
                :aria-current="current === section.id ? 'true' : undefined"
                @click="choose(section.id)"
              >
                {{ section.title }}
              </button>
            </li>
          </ul>
        </div>
      </nav>
      <div class="help-body">
        <p v-if="query.trim()" class="search-result" role="status">
          {{
            found.length
              ? `Найдено разделов: ${found.length}.`
              : 'Ничего не найдено. Попробуйте другое слово или очистите поиск.'
          }}
        </p>
        <HelpArticle
          v-for="section in found"
          :id="`help-${section.id}`"
          :key="section.id"
          :section="section"
          :class="{ current: current === section.id }"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.help-layout {
  display: grid;
  grid-template-columns: minmax(12rem, min(30%, 17rem)) minmax(0, 1fr);
  gap: 1.2rem;
  align-items: start;
}
.toc {
  position: sticky;
  top: 1rem;
  max-height: calc(100vh - 2rem);
  overflow: auto;
  padding: 1rem;
  border: 1px solid var(--color-border);
  border-radius: 0.6rem;
  background: var(--color-surface);
}
.search {
  display: grid;
  gap: 0.3rem;
  margin-bottom: 0.8rem;
  font-weight: 600;
}
.search input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 0.45rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  font: inherit;
  font-weight: 400;
}
.toc-group p {
  margin: 0.8rem 0 0.3rem;
  color: var(--color-text-muted);
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.toc ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.toc button {
  width: 100%;
  padding: 0.3rem 0.4rem;
  border: 0;
  border-radius: 0.3rem;
  background: none;
  color: var(--color-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.toc button:hover,
.toc button[aria-current='true'] {
  background: var(--color-primary-surface);
}
.help-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  min-width: 0;
}
.search-result {
  margin: 0;
  color: var(--color-text-muted);
}
@media (max-width: 900px) {
  .help-layout {
    grid-template-columns: 1fr;
  }
  .toc {
    position: static;
    max-height: none;
  }
}
</style>
