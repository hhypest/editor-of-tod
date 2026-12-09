<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import Pu66CardPicker from './Pu66CardPicker.vue'
import { pu66DisplayRows } from '../domain/pu66-sheet-fields'
import type { Pu66SchemeRecord } from '../domain/pu66-snapshot'
import type { Pu66ListEntry } from '../services/local-pu66'

defineProps<{
  cards: readonly Pu66ListEntry[]
  card: Pu66SchemeRecord | null
  cardKey: string
  loading: boolean
}>()
const emit = defineEmits<{ choose: [key: string] }>()
</script>
<template>
  <section class="card" aria-labelledby="new-scheme-card-title">
    <HelpLink section="pu66" />
    <h3 id="new-scheme-card-title">Карточка ПУ-66</h3>
    <Pu66CardPicker
      v-if="cards.length"
      :model-value="cardKey"
      id-prefix="new-scheme-pu66"
      :cards="cards"
      @update:model-value="emit('choose', $event)"
    />
    <p v-if="loading" class="hint">Читаю локальный реестр ПУ-66…</p>
    <p v-else-if="!card" class="hint">
      Найдите и выберите карточку переезда — без неё проект не создаётся.
    </p>
    <div v-if="card" class="preview" role="status">
      <p class="hint">Будет закреплено в проекте (версия № {{ card.revision }}):</p>
      <dl>
        <dt>Идентификатор</dt>
        <dd>{{ card.referenceId }}</dd>
        <dt>Местоположение</dt>
        <dd>{{ card.location }}</dd>
        <dt>Подпись оси</dt>
        <dd>{{ card.axisLabel }}</dd>
        <dt>Дорога</dt>
        <dd>{{ card.roadName || 'не указана' }}</dd>
        <dt>Ширина проезжей части, м</dt>
        <dd>{{ card.crossingWidthMetres ?? 'не указана' }}</dd>
        <dt>Длина в границах переезда (п. 8 ПУ-66), м</dt>
        <dd>{{ card.crossingRoadLengthMetres ?? 'не указана' }}</dd>
        <template v-for="(row, index) in pu66DisplayRows(card)" :key="index">
          <dt>{{ row.label }}</dt>
          <dd>{{ row.value }}</dd>
        </template>
      </dl>
      <button type="button" class="secondary" @click="emit('choose', '')">Выбрать другую</button>
    </div>
  </section>
</template>
<style scoped src="../styles/new-scheme-controls.css" />
<style scoped>
.card {
  margin-bottom: 1rem;
  padding: 0.8rem 1rem;
  border: 1px solid var(--color-border);
  border-radius: 0.45rem;
}
.card h3 {
  margin: 0 0 0.6rem;
}
.preview dl {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: 0.3rem 1rem;
  margin: 0.4rem 0 0.8rem;
}
.preview dt {
  font-weight: 600;
}
.preview dd {
  margin: 0;
}
.preview dt,
.preview dd {
  min-width: 0;
  overflow-wrap: anywhere;
}
@media (max-width: 40rem) {
  .preview dl {
    grid-template-columns: minmax(0, 1fr);
  }
  .preview dd {
    margin-bottom: 0.6rem;
  }
}
</style>
