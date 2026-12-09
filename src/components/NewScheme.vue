<script setup lang="ts">
import TermHint from './TermHint.vue'
import HelpLink from './HelpLink.vue'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import {
  createSchemeFromPu66,
  createUnlinkedScheme,
  newSchemeDimensions,
  newSchemeDefaults,
  type NewSchemeInput,
} from '../domain/create-scheme'
import { defaultSpeedStages, type SchemeLocation } from '../domain/normative-defaults'
import { useNormativeRules } from '../composables/useNormativeRules'
import type { Scheme } from '../domain/model'
import { selectTemplateByWorkFront, templateLabel } from '../domain/registry'
import { rebuildTemplatePlacements } from '../domain/template-placements'
import UiButton from './UiButton.vue'
import NewSchemeCardFields from './NewSchemeCardFields.vue'
import { useNewSchemeCard } from '../composables/useNewSchemeCard'
import WorkConditionsFields from './WorkConditionsFields.vue'
import PddSpeedReference from './PddSpeedReference.vue'
import { draftNumber } from '../presentation/scheme-form'
import { cellNumber } from '../domain/pu66-norms'
import type { SpeedConditions } from '../domain/decision-evidence-schema'
import { recordSpeedDecision } from '../domain/decision-evidence'
import type { SchemeDetailsDraft } from '../domain/edit-details'
import { differentCrossing, type SimilarProjectSettings } from '../domain/similar-project'
import { settlementSuggestion } from '../domain/settlement-suggestion'

const props = defineProps<{
  locked?: boolean
  active?: boolean
  similar?: SimilarProjectSettings | null
}>()
const emit = defineEmits<{ create: [scheme: Scheme]; importPu66: [] }>()
const input = reactive<NewSchemeInput>({
  locationText: '',
  directionLeft: '',
  directionRight: '',
  frontMetres: props.similar?.frontMetres ?? '',
  taperMetres: props.similar?.taperMetres ?? '',
  bufferMetres: props.similar?.bufferMetres ?? '',
  location: '',
  approachSpeedKmh: '',
  speedStagesKmh: ['', '', ''],
  yellowTemporarySigns: props.similar?.yellowTemporarySigns ?? false,
  speedConditions: { road: '', vehicle: '' },
})
const steps = ['Карточка', 'Место и размеры', 'Условия и значения'] as const
const step = ref(0)
const stepHeading = ref<HTMLElement | null>(null)
const regulation = reactive<NonNullable<NewSchemeInput['regulation']>>({
  mode: 'auto',
  hourly: '',
  straight: false,
  vis: false,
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
  kind: props.similar?.kind ?? 'unknown',
  durationHours: props.similar?.durationHours ?? '',
  daylight: props.similar?.daylight ?? 'unknown',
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

const eligibleCards = computed(() =>
  props.similar
    ? cards.value.filter((entry) =>
        differentCrossing(props.similar!.referenceId, entry.referenceId),
      )
    : cards.value,
)

const choice = computed(() => {
  const number = draftNumber(input.frontMetres)
  return number !== null && Number.isFinite(number) && number > 0
    ? selectTemplateByWorkFront(number, rules.value)
    : null
})

const placeProblem = computed(() => {
  try {
    newSchemeDimensions(input, rules.value, card.value)
  } catch (cause) {
    return cause instanceof Error ? cause.message : 'Проверьте размеры зоны работ.'
  }
  return input.location ? '' : 'Укажите, где проходят работы.'
})

function goToStep(index: number) {
  error.value = ''
  step.value = index
  void nextTick(() => stepHeading.value?.focus())
}

watch(card, (current, previous) => {
  // A removed or revised card must be reviewed again before creating the project.
  if (previous && current !== previous && step.value !== 0) step.value = 0
})

function advance() {
  if (!card.value || busy.value || props.locked) return
  if (step.value === 2) return create(true)
  if (step.value === 0 || !placeProblem.value) goToStep(step.value + 1)
}

function create(build: boolean) {
  return createWithCard(
    (selected) => {
      if (props.similar && !differentCrossing(props.similar.referenceId, selected.referenceId))
        throw new Error('Выберите другую карточку ПУ-66.')
      input.workConditions = conditionsInput()
      input.regulation = {
        ...regulation,
        mode: choice.value?.code === 'b34' ? regulation.mode : 'auto',
      }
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
      if (build) created = rebuildTemplatePlacements(created, rules.value).scheme
      emit('create', created)
    },
  )
}
</script>

<template>
  <section aria-labelledby="new-scheme-title">
    <HelpLink section="new-project" />
    <h2 id="new-scheme-title">
      {{ similar ? 'Создать похожий проект' : 'Новый проект по карточке ПУ-66' }}
    </h2>
    <p v-if="similar" class="hint">
      Из проекта «{{ similar.referenceId }}» подставлены размеры, срок, время работ и фон знаков.
      Выберите другую карточку ПУ-66 и проверьте условия нового переезда.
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
    <form v-else novalidate @submit.prevent="advance">
      <ol class="wizard-progress" aria-label="Шаги создания проекта">
        <li
          v-for="(label, index) in steps"
          :key="label"
          :aria-current="index === step ? 'step' : undefined"
        >
          {{ label }}
        </li>
      </ol>
      <h3 ref="stepHeading" tabindex="-1">Шаг {{ step + 1 }} из 3. {{ steps[step] }}</h3>
      <p v-if="step && card" class="hint">
        {{ card.referenceId }} · {{ card.location }} · версия № {{ card.revision }}
      </p>
      <fieldset :disabled="locked || busy || registry === 'loading'">
        <NewSchemeCardFields
          v-show="step === 0"
          :cards="eligibleCards"
          :card="card"
          :card-key="cardKey"
          :loading="registry === 'loading'"
          @choose="chooseCard"
        />
        <p
          v-if="similar && step === 0 && registry === 'ready' && !eligibleCards.length"
          role="status"
        >
          Для похожего проекта нужна карточка другого переезда. Импортируйте её в локальный реестр.
        </p>
        <template v-if="step === 1">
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
              ><TermHint term="front">Фронт работ, м</TermHint>
              <input
                v-model="input.frontMetres"
                type="text"
                inputmode="decimal"
                required
                @input="input.frontFromPu66 = false"
              />
            </label>
            <label
              ><TermHint term="taper">Отвод, м</TermHint>
              <input v-model="input.taperMetres" type="text" inputmode="decimal" required />
            </label>
            <label
              ><TermHint term="buffer">Буфер, м</TermHint>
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
            {{ rules.b34MaxFrontMetres }} м — Б.33. После создания можно явно выбрать Б.34 с
            частичным фронтом. Пункт 8 задаёт полную длину ответственности за текущий ремонт, по
            половине от оси переезда в каждую сторону.
          </p>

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
        </template>
        <template v-if="step === 2">
          <WorkConditionsFields v-model="workConditions" />
          <div class="fields">
            <label
              >Интенсивность в двух направлениях, авт./ч
              <input v-model="regulation.hourly" type="text" inputmode="decimal" />
            </label>
            <label v-if="choice?.code === 'b34'"
              >Способ пропуска для Б.34
              <select v-model="regulation.mode">
                <option value="auto">Решение не принято</option>
                <option value="signs">Знаки приоритета</option>
                <option value="one">Один регулировщик</option>
                <option value="two">Два регулировщика</option>
              </select>
            </label>
          </div>
          <template v-if="choice?.code === 'b34'">
            <label class="checkbox"
              ><input type="checkbox" v-model="regulation.vis" /> Видимость встречного автомобиля
              ограничена</label
            >
            <label class="checkbox"
              ><input type="checkbox" v-model="regulation.straight" /> Прямой участок; регулировщик
              виден с обоих концов рабочей зоны</label
            >
          </template>
          <p v-else class="hint">Для Б.33 предусмотрены два регулировщика.</p>
          <p class="hint">
            Скорость на подходе — {{ input.approachSpeedKmh }} км/ч, в зоне работ —
            {{ input.speedStagesKmh[2] }} км/ч.
          </p>
          <details>
            <summary>Скорости и оформление знаков</summary>
            <p class="hint">
              Скорости подставлены предварительно: применимость по виду дороги, ТС и знакам нужно
              сверить. Расстояния до знаков подставятся при создании проекта. Всё можно исправить
              под местные условия — здесь или на этапе 2.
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
            <label class="checkbox">
              <input v-model="input.yellowTemporarySigns" type="checkbox" />
              Жёлтый фон временных знаков
            </label>
          </details>
        </template>
        <div class="wizard-footer">
          <p v-if="step === 1 && placeProblem" class="hint">{{ placeProblem }}</p>
          <p v-if="error" class="error" role="alert">{{ error }}</p>
          <div class="wizard-actions">
            <UiButton v-if="step > 0" @click="goToStep(step - 1)">Назад</UiButton>
            <UiButton v-if="step === 2" @click="create(false)">Создать проект без сборки</UiButton>
            <UiButton primary type="submit" :disabled="!card || (step === 1 && !!placeProblem)">
              {{ step === 2 ? 'Создать и собрать схему' : 'Далее' }}
            </UiButton>
          </div>
        </div>
      </fieldset>
    </form>
  </section>
</template>

<style scoped src="../styles/new-scheme-controls.css" />
<style scoped>
.wizard-progress,
.wizard-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem 1.6rem;
}
.wizard-progress {
  padding-inline-start: 1.5rem;
  color: var(--color-text-muted);
}
.wizard-progress [aria-current] {
  color: var(--color-primary);
  font-weight: 700;
}
.wizard-footer {
  position: sticky;
  bottom: 0;
  z-index: 1;
  padding-block: 0.75rem;
  border-top: 1px solid var(--color-border);
  background: var(--color-surface);
  margin-top: 1rem;
}
.wizard-footer p {
  margin: 0 0 0.6rem;
}
.wizard-actions {
  align-items: center;
}
summary {
  cursor: pointer;
  padding-block: 0.6rem;
}
select {
  font: inherit;
  padding: 0.5rem;
  width: 100%;
}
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
