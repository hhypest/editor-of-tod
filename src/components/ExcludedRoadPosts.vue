<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import type { Scheme } from '../domain/model'
defineProps<{ exclusions: Scheme['roadObjectExclusions']; locked: boolean }>()
const emit = defineEmits<{ restore: [id: number] }>()
</script>

<template>
  <section v-if="exclusions?.objects.length" class="excluded-posts" data-excluded-road-posts>
    <HelpLink section="stage-objects" />
    <h3>Исключённые стойки примыканий</h3>
    <p>
      Эти стойки сохранены в проекте вместе со знаками, замером и связью, но не рисуются на листе.
      Восстановление возвращает сохранённые данные. Положение на ветви учитывает текущее положение
      её узла; автоматический пересчёт не выполняется.
    </p>
    <ul>
      <li v-for="item in exclusions.objects" :key="item.post.id" :data-excluded-post="item.post.id">
        <span
          >Стойка № {{ item.post.id }} — узел № {{ item.link.nodeId }}:
          {{ item.post.signIds.join(', ') }}</span
        >
        <span v-if="item.link.calculation"
          ><template v-if="item.link.calculation.ruleId === 'project-tee-transfer-v1'"
            >Перенос на ветви из стойки № {{ item.link.calculation.sourcePlacementId }};</template
          >
          <template v-else>Предупреждение примыкания по Д3/Д9;</template>
          {{
            item.link.calculation.state === 'modified'
              ? 'сохранена ручная правка'
              : 'сохранён расчётный вариант'
          }}.</span
        >
        <button type="button" :disabled="locked" @click="emit('restore', item.post.id)">
          Восстановить стойку № {{ item.post.id }}
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.excluded-posts {
  border-top: 1px solid var(--color-border);
  margin-top: 1rem;
  padding-top: 1rem;
}
h3 {
  font-size: 1.05rem;
}
p {
  color: var(--color-text-muted);
  line-height: 1.5;
}
ul {
  padding-left: 1.2rem;
}
li {
  margin: 0.7rem 0;
}
span {
  display: block;
  margin-bottom: 0.4rem;
}
button {
  font: inherit;
  padding: 0.45rem 0.7rem;
  cursor: pointer;
}
button:disabled {
  cursor: default;
}
:focus-visible {
  outline: 3px solid var(--color-focus);
  outline-offset: 2px;
}
</style>
