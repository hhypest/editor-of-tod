<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { computed } from 'vue'
import type { ReviewReport } from '../application/review-report'
import type { ReviewLocation } from '../presentation/review/map-review-target'

const props = defineProps<{
  report: ReviewReport
  issueCount: number
  ready: boolean
  released: boolean
}>()
const emit = defineEmits<{ navigate: [location: ReviewLocation] }>()
const requisites = computed(() =>
  props.report.toFill.filter((item) => item.path.startsWith('titleBlock.')),
)
const blocked = computed(
  () => props.report.toVerify.filter((item) => item.state.status === 'blocked').length,
)
const stale = computed(
  () => props.report.toVerify.filter((item) => item.state.status === 'stale').length,
)
</script>
<template>
  <nav class="release-checklist" aria-label="Чек-лист выпуска">
    <ol>
      <li>
        <div>
          <HelpLink section="stage-review" />
          <strong>Реквизиты</strong>
          <p>
            {{
              requisites.length
                ? 'Групп с пустыми полями: ' + requisites.length
                : 'Все группы заполнены'
            }}.
          </p>
          <small v-if="requisites.length">Можно дополнить на бумаге.</small>
          <button v-if="requisites[0]" type="button" @click="emit('navigate', requisites[0])">
            Заполнить реквизиты
          </button>
          <a v-else href="#details-title">Посмотреть реквизиты</a>
        </div>
      </li>
      <li>
        <div>
          <strong>Ручная проверка</strong>
          <p>Отмечено {{ report.markedCount }} из {{ report.toVerify.length }}.</p>
          <progress
            v-if="report.toVerify.length"
            :value="report.markedCount"
            :max="report.toVerify.length"
            aria-label="Выполнено ручных проверок"
          />
          <small v-if="stale">Проверить заново: {{ stale }}</small>
          <small v-if="blocked">Недоступно для отметки: {{ blocked }}</small>
          <a href="#manual-review-title">К ручным проверкам</a>
        </div>
      </li>
      <li>
        <div>
          <strong>Выпуск</strong>
          <p aria-live="polite">
            {{
              released
                ? 'Выпуск подтверждён'
                : ready
                  ? 'Лист можно подтвердить'
                  : 'Выпуск пока недоступен'
            }}
          </p>
          <small v-if="issueCount">Замечаний к листу: {{ issueCount }}</small>
          <a href="#release-controls">{{
            ready ? 'К подтверждению и печати' : 'Посмотреть условия выпуска'
          }}</a>
        </div>
      </li>
    </ol>
  </nav>
</template>
<style scoped>
ol {
  counter-reset: step;
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}
li {
  counter-increment: step;
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
  padding: 0.7rem;
  border: 1px solid var(--color-border);
  border-radius: 0.5rem;
  background: var(--color-surface);
}
li::before {
  content: counter(step);
  display: grid;
  place-items: center;
  flex: none;
  width: 1.55rem;
  height: 1.55rem;
  border-radius: 50%;
  background: var(--color-primary-surface);
  color: var(--color-primary);
  font-weight: 700;
}
p {
  margin: 0.3rem 0;
  font-size: 0.92rem;
}
small {
  display: block;
  color: var(--color-text-muted);
}
progress {
  width: 100%;
  height: 0.5rem;
  display: block;
  margin: 0.4rem 0;
  accent-color: var(--color-primary);
}
a,
button {
  display: inline-block;
  margin-top: 0.3rem;
  padding: 0.2rem 0;
  border: 0;
  background: transparent;
  color: var(--color-primary);
  font: inherit;
  font-size: 0.88rem;
  text-decoration: underline;
  cursor: pointer;
}
@media (min-width: 760px) and (max-width: 1150px) {
  ol {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
