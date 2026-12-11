<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Scheme } from '../domain/model'
import {
  applyPlacementGroup,
  groupActionProblem,
  type GroupAction,
} from '../domain/placement-groups'
import { placementTitle } from '../domain/placement-labels'
import UiButton from './UiButton.vue'
const props = defineProps<{ scheme: Scheme; locked: boolean; choices?: Scheme['placements'] }>()
const ids = defineModel<number[] | null>({ required: true })
const emit = defineEmits<{ apply: [scheme: Scheme] }>()
const selected = computed(() => {
  const byId = new Map((props.choices ?? props.scheme.placements).map((p) => [p.id, p]))
  return (ids.value ?? []).flatMap((id) => byId.get(id) ?? [])
})
const mirrorProblem = computed(() => groupActionProblem(props.scheme, selected.value, 'opposite'))
const alignProblem = computed(() => groupActionProblem(props.scheme, selected.value, 'align'))
const message = ref('')
watch(
  [() => props.scheme, ids],
  () => {
    message.value = ''
  },
  { flush: 'sync' },
)
function toggle(id: number) {
  const current = ids.value ?? []
  ids.value = current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
}
async function run(action: GroupAction) {
  if (props.locked || ids.value === null || ids.value.length !== selected.value.length) return
  try {
    const next = applyPlacementGroup(props.scheme, ids.value, action)
    if (next === props.scheme) {
      message.value = 'Выбранные стойки уже стоят в одном ряду.'
      return
    }
    const created = next.placements.slice(props.scheme.placements.length)
    emit('apply', next)
    if (created.length) ids.value = created.map((p) => p.id)
    await nextTick()
    message.value = created.length
      ? 'Создано и выделено копий: ' + created.length + '.'
      : 'Стойки выровнены.'
  } catch (cause) {
    message.value =
      cause instanceof Error ? cause.message : 'Не удалось применить действие к группе.'
  }
}
</script>
<template>
  <section class="group-actions" aria-label="Групповые действия">
    <UiButton
      :disabled="locked && ids === null"
      :aria-pressed="ids !== null"
      @click="ids = ids === null ? [] : null"
    >
      {{ ids === null ? 'Выбрать несколько' : 'Завершить выбор' }}
    </UiButton>
    <template v-if="ids !== null">
      <span>Выбрано объектов: {{ selected.length }}</span>
      <p>Нажмите на объект на листе, чтобы добавить его в группу или снять выделение.</p>
      <details>
        <summary>Выбрать из списка</summary>
        <div class="choices">
          <label v-for="p in choices ?? scheme.placements" :key="p.id">
            <input
              type="checkbox"
              :checked="ids.includes(p.id)"
              :disabled="locked"
              @change="toggle(p.id)"
            />
            № {{ p.id }} · {{ placementTitle(p) }}
          </label>
        </div>
      </details>
      <div class="commands">
        <UiButton :disabled="locked || !selected.length" @click="run('copy')">
          Копировать выбранное
        </UiButton>
        <UiButton
          :disabled="locked || !!mirrorProblem"
          :title="mirrorProblem"
          @click="run('opposite')"
        >
          Повторить для встречного направления
        </UiButton>
        <UiButton :disabled="locked || !!alignProblem" :title="alignProblem" @click="run('align')">
          Выровнять стойки в ряд
        </UiButton>
      </div>
      <p v-if="selected.length && mirrorProblem">{{ mirrorProblem }}</p>
      <p v-if="!alignProblem">Высоту ряда задаёт первая выбранная стойка № {{ ids[0] }}.</p>
      <p v-if="message" role="status">{{ message }}</p>
    </template>
  </section>
</template>
<style scoped>
.group-actions {
  margin: 0.75rem 0;
}
.group-actions > span {
  margin-inline-start: 0.6rem;
}
.group-actions p,
.commands {
  margin: 0.5rem 0;
}
.choices {
  display: grid;
  max-height: 12rem;
  overflow: auto;
  gap: 0.3rem;
}
.commands {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
</style>
