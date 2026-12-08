<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  createSchemeFromPu66,
  createUnlinkedScheme,
  newSchemeDefaults,
  type NewSchemeInput,
} from '../domain/create-scheme'
import { defaultSpeedStages, type SchemeLocation } from '../domain/normative-defaults'
import { useNormativeRules } from '../composables/useNormativeRules'
import type { Scheme } from '../domain/model'
import { selectTemplateByWorkFront, templateLabel } from '../domain/registry'
import NewSchemeCardFields from './NewSchemeCardFields.vue'
import { useNewSchemeCard } from '../composables/useNewSchemeCard'
import WorkConditionsFields from './WorkConditionsFields.vue'
import PddSpeedReference from './PddSpeedReference.vue'
import { draftNumber } from '../presentation/scheme-form'
import { cellNumber } from '../domain/pu66-norms'
import type { SpeedConditions } from '../domain/decision-evidence-schema'
import { recordSpeedDecision } from '../domain/decision-evidence'
import type { SchemeDetailsDraft } from '../domain/edit-details'
import { settlementSuggestion } from '../domain/settlement-suggestion'

const props = defineProps<{ locked?: boolean; active?: boolean }>()
const emit = defineEmits<{ create: [scheme: Scheme]; importPu66: [] }>()
const input = reactive<NewSchemeInput>({
  locationText: '',
  directionLeft: '',
  directionRight: '',
  frontMetres: '',
  taperMetres: '',
  bufferMetres: '',
  location: '',
  approachSpeedKmh: '',
  speedStagesKmh: ['', '', ''],
  yellowTemporarySigns: false,
  speedConditions: { road: '', vehicle: '' },
})
const recordChosenSpeed = ref(false)
function selectSpeedConditions(conditions: SpeedConditions) {
  input.speedConditions = conditions
  recordChosenSpeed.value = false
}
function applySpeedReference(value: number) {
  if (props.locked) return
  approachSpeed.value = String(value)
  recordChosenSpeed.value = true
}
const { rules } = useNormativeRules()
const workConditions = ref<SchemeDetailsDraft['parameters']['workConditions']>({
  kind: 'unknown',
  durationHours: '',
  daylight: 'unknown',
  regulatorsPresent: false,
  sectionMetres: '',
})
function conditionsInput(): Scheme['parameters']['workConditions'] {
  const conditions = workConditions.value
  return {
    ...conditions,
    durationHours: conditions.durationHours.trim()
      ? (draftNumber(conditions.durationHours) ?? NaN)
      : null,
    sectionMetres: conditions.sectionMetres.trim()
      ? (draftNumber(conditions.sectionMetres) ?? NaN)
      : null,
  }
}

function usePu66Front(): void {
  if (props.locked || busy.value) return
  const maximum = card.value ? cellNumber(card.value.crossingRoadLengthMetres) : null
  if (maximum === null || maximum <= 0) return
  input.frontMetres = String(maximum)
  input.frontFromPu66 = true
}

/** Ступени формы совпадают с расчётными от скорости (или ещё не введены). */
function stagesAreDefault(approach: string): boolean {
  if (input.speedStagesKmh.every((value) => !value.trim())) return true
  const speed = draftNumber(approach)
  if (speed === null) return false
  const expected = defaultSpeedStages(speed, rules.value).map(String)
  return input.speedStagesKmh.every(
    (value, index) => draftNumber(value) === Number(expected[index]),
  )
}

/**
 * Выбор местоположения подставляет разрешённую скорость и ступени по нормативным параметрам.
 * Исправленные составителем значения остаются: скорость меняется, только если была пустой
 * или равной значению по умолчанию прежнего местоположения.
 */
function chooseLocation(to: SchemeLocation): void {
  const from = input.location
  if (from === to) return
  const previousDefault = from ? String(rules.value.allowedSpeedKmh[from]) : ''
  const keepStages = !stagesAreDefault(input.approachSpeedKmh)
  input.location = to
  input.speedConditions = { road: '', vehicle: '' }
  recordChosenSpeed.value = false
  if (
    !input.approachSpeedKmh.trim() ||
    draftNumber(input.approachSpeedKmh) === draftNumber(previousDefault)
  )
    input.approachSpeedKmh = newSchemeDefaults(to, rules.value).approachSpeedKmh
  if (!keepStages) fillStages()
}

const settlementHint = computed(() =>
  input.location === 'in' ? null : settlementSuggestion(card.value?.roadName ?? ''),
)

function fillStages(): void {
  const speed = draftNumber(input.approachSpeedKmh)
  if (speed !== null)
    input.speedStagesKmh = defaultSpeedStages(speed, rules.value).map(String) as [
      string,
      string,
      string,
    ]
}

/** Скорость применяется по завершении ввода: ступени пересчитываются, если не исправлены. */
const approachSpeed = computed({
  get: () => input.approachSpeedKmh,
  set: (value: string) => {
    const keepStages = !stagesAreDefault(input.approachSpeedKmh)
    input.approachSpeedKmh = value
    if (!keepStages) fillStages()
  },
})
const { cards, registry, cardKey, card, error, busy, chooseCard, loadCards, createWithCard } =
  useNewSchemeCard(props, () => {
    input.frontFromPu66 = false
  })

const choice = computed(() => {
  const number = draftNumber(input.frontMetres)
  return number !== null && Number.isFinite(number) && number > 0
    ? selectTemplateByWorkFront(number, rules.value)
    : null
})

function create() {
  return createWithCard(
    (selected) => {
      input.workConditions = conditionsInput()
      createUnlinkedScheme({ ...input, referenceId: selected.referenceId }, { rules: rules.value })
    },
    (latest) => {
      let created = createSchemeFromPu66(input, latest, { rules: rules.value })
      if (recordChosenSpeed.value)
        created = recordSpeedDecision(
          created,
          rules.value,
          'Выбран справочник скорости по указанному виду дороги и ТС; состав потока и действующие знаки требуют отдельной сверки.',
        )
      emit('create', created)
    },
  )
}
</script>

<template>
  <section aria-labelledby="new-scheme-title">
    <h2 id="new-scheme-title">Новый проект по карточке ПУ-66</h2>
    <p class="hint">
      Новая схема начинается только с карточки переезда из локального реестра ПУ-66: идентификатор,
      местоположение, подпись оси, дорога и ширина проезжей части попадут в проект из выбранной
      версии карточки. Измеренные размеры заполните сами; скорости и расстояния до знаков
      подставятся по нормативным значениям после выбора местоположения. Выбор карточки не считается
      её сверкой. После ввода условий на этапе 2 можно собрать условную расстановку на этапе 3.
    </p>
    <div v-if="registry === 'empty' || registry === 'unavailable'" class="blocked" role="alert">
      <p v-if="registry === 'empty'">
        <strong>В локальном реестре нет карточек ПУ-66 — начать новый проект невозможно.</strong>
        Импортируйте книги ПУ-66 в разделе «Реестры», затем вернитесь сюда.
      </p>
      <p v-else>
        <strong>Локальный реестр ПУ-66 недоступен — начать новый проект невозможно.</strong>
        Перезапустите программу и повторите попытку.
      </p>
      <div class="actions">
        <button
          v-if="registry === 'empty'"
          type="button"
          class="primary"
          @click="emit('importPu66')"
        >
          Импортировать ПУ-66
        </button>
        <button type="button" class="secondary" @click="loadCards">Проверить снова</button>
      </div>
      <p class="hint">
        Сохранённые проекты открываются во вкладке «Мои проекты», файлы проектов — во вкладке
        «Открыть файл».
      </p>
    </div>
    <form v-else @submit.prevent="create">
      <fieldset :disabled="locked || busy || registry === 'loading'">
        <NewSchemeCardFields
          :cards="cards"
          :card="card"
          :card-key="cardKey"
          :loading="registry === 'loading'"
          @choose="chooseCard"
        />
        <div class="fields">
          <label
            >Участок
            <input v-model="input.locationText" type="text" maxlength="5000" />
          </label>
          <label
            >Направление слева
            <input v-model="input.directionLeft" type="text" maxlength="5000" />
          </label>
          <label
            >Направление справа
            <input v-model="input.directionRight" type="text" maxlength="5000" />
          </label>
          <label
            >Фронт работ, м
            <input
              v-model="input.frontMetres"
              type="text"
              inputmode="decimal"
              required
              @input="input.frontFromPu66 = false"
            />
          </label>
          <label
            >Отвод, м
            <input v-model="input.taperMetres" type="text" inputmode="decimal" required />
          </label>
          <label
            >Буфер, м
            <input v-model="input.bufferMetres" type="text" inputmode="decimal" required />
          </label>
        </div>
        <button
          v-if="card && (cellNumber(card.crossingRoadLengthMetres) ?? 0) > 0"
          type="button"
          @click="usePu66Front"
        >
          Взять фронт из п. 8 ПУ-66
        </button>
        <p class="hint">
          Наибольший фронт работ на переезде: {{ rules.frontLimitMetres }} м ({{
            rules.sources['project-front-limit']
          }}). Длина п. 8 выбранной ПУ-66 дополнительно ограничивает фронт; отгон и буфер
          учитываются отдельно. Подстановка из п. 8 выбирает сплошной фронт; при длине свыше
          {{ rules.b34MaxFrontMetres }} м — Б.33. После создания можно явно выбрать Б.34 с частичным
          фронтом. Пункт 8 задаёт полную длину ответственности за текущий ремонт, по половине от оси
          переезда в каждую сторону.
        </p>
        <WorkConditionsFields v-model="workConditions" />
        <p v-if="choice" class="hint" role="status">
          По длине фронта предварительно выбран вариант
          <strong>{{ templateLabel(choice.code) }}</strong>. Фронт до
          {{ rules.b34MaxFrontMetres }} м включительно — Б.34, больше — Б.33 ({{
            rules.sources['project-b34-max-front']
          }}).
        </p>
        <fieldset class="location" :disabled="locked || busy">
          <legend>Где проходят работы</legend>
          <div v-if="settlementHint" class="hint" data-test="settlement-suggestion">
            <p>
              В названии дороги из ПУ-66 есть «{{ settlementHint.marker }}». Возможно, место работ
              находится в населённом пункте. Это только предположение: проверьте границы, название
              дороги само по себе их не определяет.
            </p>
            <button type="button" @click="chooseLocation('in')">
              Подтвердить: в населённом пункте
            </button>
          </div>
          <label class="radio">
            <input
              type="radio"
              name="new-scheme-location"
              value="out"
              :checked="input.location === 'out'"
              required
              @change="chooseLocation('out')"
            />
            Вне населённого пункта
          </label>
          <label class="radio">
            <input
              type="radio"
              name="new-scheme-location"
              value="in"
              :checked="input.location === 'in'"
              @change="chooseLocation('in')"
            />
            В населённом пункте
          </label>
        </fieldset>
        <template v-if="input.location">
          <p class="hint">
            Скорости подставлены предварительно: применимость по виду дороги, ТС и знакам нужно
            сверить. Расстояния до знаков подставятся при создании проекта. Всё можно исправить под
            местные условия — здесь или на этапе 2.
          </p>
          <div class="fields compact">
            <label
              >Разрешённая скорость на подходе, км/ч
              <input v-model.lazy="approachSpeed" type="text" inputmode="decimal" required />
            </label>
            <label v-if="input.location === 'out'"
              >Первая ступень 3.24
              <input v-model="input.speedStagesKmh[0]" type="text" inputmode="decimal" required
            /></label>
            <label v-if="input.location === 'out'"
              >Вторая ступень 3.24
              <input v-model="input.speedStagesKmh[1]" type="text" inputmode="decimal" required
            /></label>
            <label
              >Скорость в зоне работ, км/ч
              <input v-model="input.speedStagesKmh[2]" type="text" inputmode="decimal" required
            /></label>
          </div>
          <PddSpeedReference
            :location="input.location"
            :rules="rules"
            :locked="locked"
            :selection="input.speedConditions ?? { road: '', vehicle: '' }"
            @select="selectSpeedConditions"
            @apply="applySpeedReference"
          />
        </template>
        <label class="checkbox">
          <input v-model="input.yellowTemporarySigns" type="checkbox" />
          Жёлтый фон временных знаков
        </label>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button type="submit" class="primary" :disabled="!card || !input.location">
          Создать проект
        </button>
      </fieldset>
    </form>
  </section>
</template>

<style scoped src="../styles/new-scheme-controls.css" />
<style scoped>
h2 {
  margin-top: 0;
}
.error {
  color: var(--color-danger-text);
  font-weight: 600;
}
fieldset {
  border: 0;
  margin: 0;
  padding: 0;
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: 0.8rem 1rem;
}
.fields.compact {
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  align-items: end;
}
label {
  display: block;
  font-size: 0.9rem;
  font-weight: 600;
}
input[type='text'] {
  display: block;
  width: 100%;
  box-sizing: border-box;
  margin-top: 0.3rem;
  padding: 0.55rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  font: inherit;
}
.checkbox {
  margin: 1rem 0;
}
.blocked {
  padding: 0.9rem 1rem;
  border-left: 3px solid var(--color-warning-text);
  border-radius: 0.35rem;
  background: var(--color-warning-surface);
  line-height: 1.5;
}
.blocked p {
  margin: 0 0 0.7rem;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  margin-bottom: 0.7rem;
}
.location {
  margin: 1rem 0 0.6rem;
}
.location legend {
  margin-bottom: 0.4rem;
  font-weight: 600;
}
.radio {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin-right: 1.4rem;
  font-weight: 400;
}
input[readonly] {
  background: var(--color-surface-muted);
}
</style>
