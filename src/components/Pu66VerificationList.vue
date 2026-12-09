<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { annualPu66ReviewStatus, localCalendarDate } from '../domain/pu66-review'
import type { usePu66Verification } from '../composables/usePu66Verification'
import type { listPu66ImportSummaries } from '../services/local-pu66'
type Crossing = Awaited<ReturnType<typeof listPu66ImportSummaries>>[number]
const props = defineProps<{
  workflow: ReturnType<typeof usePu66Verification>
  crossings: Crossing[]
  loading: boolean
}>()
const {
  error,
  notice,
  busy,
  selectedCard,
  verificationKey,
  verifiedAt,
  verifiedBy,
  verificationHistory,
  historyBusy,
  saveVerification,
} = props.workflow
function verificationStatus(card: Crossing): string {
  const status = annualPu66ReviewStatus(
    card.verification?.verifiedAt ?? null,
    localCalendarDate(new Date()),
  )
  if (status.kind === 'unverified') return 'Сверка этой версии не зарегистрирована.'
  const suffix = `Следующий срок: ${status.nextDue}.`
  if (status.kind === 'due') return `Сверить сегодня. ${suffix}`
  if (status.kind === 'overdue') return `Срок сверки прошёл. ${suffix}`
  return `Сверка зарегистрирована. ${suffix}`
}
</script>

<template>
  <HelpLink section="pu66" />
  <h3>Локальная сверка импортированных карточек</h3>
  <p v-if="error" role="alert" class="error">{{ error }}</p>
  <p v-if="notice" role="status">{{ notice }}</p>
  <p v-if="crossings.length === 0">Импортированных карточек пока нет.</p>
  <ul v-else>
    <li v-for="card in crossings" :key="card.referenceId">
      <strong>{{ card.location }}</strong> ({{ card.section }}) —
      {{ card.roadName || 'дорога не указана' }}. Ширина:
      {{ card.crossingWidthMetres ?? 'не указана' }} м; длина пересечения:
      {{ card.crossingRoadLengthMetres ?? 'не указана' }} м; автомобили в сутки:
      {{ card.carCountPerDay ?? 'не указано' }}.
      <small>Локальный ключ: {{ card.referenceId }}; версия {{ card.revision }}.</small>
      <small>{{ verificationStatus(card) }}</small>
      <small v-if="card.verification">
        Дата: {{ card.verification.verifiedAt }}; выверил(а): {{ card.verification.verifiedBy }}.
      </small>
    </li>
  </ul>

  <form v-if="crossings.length" class="verification-form" @submit.prevent="saveVerification">
    <h4>Учёт ежегодной сверки ПУ-66</h4>
    <p>
      Линейное подразделение выверяет ПУ-66 30 января каждого года. Импорт Excel не отмечает
      карточку как выверенную. Записывайте результат только после фактической сверки; новая версия
      файла потребует отдельной записи.
    </p>
    <label>
      Карточка
      <select v-model="verificationKey" :disabled="loading || busy" required>
        <option value="">Выберите карточку</option>
        <option v-for="card in crossings" :key="card.referenceId" :value="card.referenceId">
          {{ card.location }} · версия {{ card.revision }}
        </option>
      </select>
    </label>
    <label
      >Фактическая дата сверки
      <input v-model="verifiedAt" type="date" :max="localCalendarDate(new Date())" required
    /></label>
    <label
      >Линейное подразделение / ответственный
      <input v-model="verifiedBy" type="text" maxlength="240" required
    /></label>
    <button type="submit" :disabled="loading || busy || !selectedCard">
      Записать результат сверки
    </button>
  </form>
  <div v-if="selectedCard">
    <h4>История сверок выбранной карточки</h4>
    <p v-if="historyBusy">Загрузка истории…</p>
    <p v-else-if="!verificationHistory.length">Записей пока нет.</p>
    <ul v-else>
      <li v-for="(record, index) in verificationHistory" :key="index">
        Версия {{ record.cardRevision }} · сверена {{ record.verifiedAt }} ·
        {{ record.verifiedBy }} · запись внесена {{ record.recordedAt }}
      </li>
    </ul>
  </div>
</template>
<style scoped src="../styles/registry-import-fields.css"></style>
<style scoped>
small {
  color: var(--color-text-muted);
}
small {
  display: block;
}
</style>
