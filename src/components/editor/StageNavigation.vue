<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  editorStages,
  stageLabels,
  type EditorStage,
  type EditorView,
} from '../../presentation/editor-navigation'
import type { StageReadiness } from '../../presentation/review/stage-readiness'

const props = defineProps<{ stage: EditorStage; remaining: StageReadiness; pending: boolean }>()
const emit = defineEmits<{ show: [view: EditorView] }>()
const previous = computed(() => editorStages[editorStages.indexOf(props.stage) - 1])
const following = computed(() => editorStages[editorStages.indexOf(props.stage) + 1])
const expanded = ref(false)
const heading = ref<HTMLElement>()
watch(
  () => props.stage,
  () => {
    expanded.value = false
  },
)

async function advance() {
  if (!following.value) return
  if (
    expanded.value ||
    !(props.remaining.fill.length || props.remaining.verify.length || props.pending)
  ) {
    emit('show', following.value)
    return
  }
  expanded.value = true
  await nextTick()
  heading.value?.focus()
}
</script>
<template>
  <nav class="stage-controls" aria-label="Переход между этапами">
    <section v-if="expanded" aria-labelledby="remaining-title" class="remaining">
      <h3 id="remaining-title" ref="heading" tabindex="-1">
        Что осталось на этапе «{{ stageLabels[stage][0] }}»
      </h3>
      <p v-if="pending">
        В форме есть неприменённый ввод. Список относится к последней применённой версии.
      </p>
      <template v-for="group in ['fill', 'verify'] as const" :key="group">
        <template v-if="remaining[group].length">
          <strong
            >{{ group === 'fill' ? 'Заполнить или уточнить' : 'Проверить вручную' }} ({{
              remaining[group].length
            }})</strong
          >
          <ul>
            <li v-for="item in remaining[group]" :key="item.id">
              <strong>{{ item.title }}</strong>
              <span v-if="item.kind === 'fill'"> — {{ item.detail }}</span>
              <span v-else-if="item.markBlocked"> — {{ item.markBlocked }}</span>
            </li>
          </ul>
        </template>
      </template>
      <p>К этим пунктам можно вернуться позже.</p>
    </section>
    <button type="button" @click="emit('show', previous ?? 'projects')">
      ← {{ previous ? stageLabels[previous][0] : 'К проектам' }}
    </button>
    <button v-if="following" type="button" class="primary" @click="advance">
      {{ expanded ? 'Продолжить' : 'Далее' }} · {{ stageLabels[following][0] }} →
    </button>
  </nav>
</template>
<style scoped src="../../styles/editor-common.css" />
<style scoped>
.stage-controls {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.8rem;
  margin-top: 1.25rem;
  padding-top: 1rem;
  border-top: 1px solid var(--color-border);
}
.remaining {
  flex-basis: 100%;
}
.remaining h3 {
  margin-top: 0;
}
.remaining ul {
  margin-top: 0.35rem;
}
@media print {
  .stage-controls {
    display: none !important;
  }
}
</style>
