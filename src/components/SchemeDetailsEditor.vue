<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import FieldIssue from './FieldIssue.vue'
import { useFieldEdits, finishTextField, textControl } from '../composables/useFieldEdits'
import { templateLabel } from '../domain/registry'
import { draftNumber, regulationPreview, workFrontView } from '../presentation/scheme-form'
import WorkZoneFields from './WorkZoneFields.vue'
import DetailsTitleFields from './DetailsTitleFields.vue'
import { frontLimit } from '../domain/work-conditions'
import WorkConditionsFields from './WorkConditionsFields.vue'
import PddSpeedReference from './PddSpeedReference.vue'
import DecisionEvidencePanel from './DecisionEvidencePanel.vue'
import { recordSpeedDecision, recordRegulationDecision } from '../domain/decision-evidence'
import type { SpeedConditions } from '../domain/decision-evidence-schema'
import { computed, ref, watch } from 'vue'
import {
  applySchemeDetails,
  changeDraftApproach,
  changeDraftLocation,
  createSchemeDetailsDraft,
  draftDefaultsFields,
  resetDraftToNormative,
  SchemeEditError,
  switchTemplateToRule,
  switchToPartialB34,
  switchToSolidB33,
  type SchemeDetailsDraft,
} from '../domain/edit-details'
import {
  defaultsParameterIds,
  distanceFields,
  distanceTitles,
  normativeMarks,
  speedTitles,
  type DistanceField,
  type NormativeMark as NormativeMarkData,
} from '../domain/normative-defaults'
import { settlementSteps } from '../domain/template-placements'
import NormativeMark from './NormativeMark.vue'
import type { Scheme } from '../domain/model'
import { regulationModeLabels } from '../domain/regulation-advice'
import { useTaperSuggestion } from '../composables/useTaperSuggestion'
import { decimalComma } from '../domain/number-format'
import { useNormativeRules } from '../composables/useNormativeRules'
import Pu66NormsPanel from './Pu66NormsPanel.vue'
import { schemeSettlementSuggestion } from '../domain/settlement-suggestion'

const props = defineProps<{
  scheme: Scheme
  locked?: boolean
  dimensionsLocked?: boolean
  mode?: 'source' | 'geometry' | 'title'
  recovery?: { details: SchemeDetailsDraft | null } | null
  /** Итог перестройки типовых объектов после применения правок (issue #106). */
  templateNotice?: string
  templateNoticeError?: boolean
}>()
const emit = defineEmits<{
  apply: [scheme: Scheme, cancelled?: () => void]
  dirty: [blocked: boolean, editing?: boolean]
  draft: [value: SchemeDetailsDraft | null]
}>()
const heading = computed(() => {
  if (props.mode === 'source') return 'Место работ и направления'
  if (props.mode === 'geometry') return 'Размеры и параметры схемы'
  if (props.mode === 'title') return 'Реквизиты листа и согласования'
  return 'Параметры и реквизиты проекта'
})
const draft = ref(createSchemeDetailsDraft(props.scheme))
const dirty = ref(false)
const blocked = ref(false)
const recovered = ref(false)
const advancedOpen = ref(false)
const edits = useFieldEdits({
  read: () => draft.value,
  base: () => createSchemeDetailsDraft(props.scheme),
  scheme: () => props.scheme,
  validate: validateDraft,
  commit: applyEdit,
  pending(pending, blockedInput) {
    dirty.value = pending
    blocked.value = blockedInput
    if (!pending) recovered.value = false
    emit('dirty', blockedInput, pending && !blockedInput)
  },
})
const { message: error, field: errorField } = edits
const status = ref('')
const zoneCodes = ['b33', 'b34'] as const
watch(
  () => props.scheme,
  (scheme) => {
    draft.value = edits.refresh(createSchemeDetailsDraft(scheme))!
  },
)

watch(
  () => props.recovery,
  (recovery) => {
    if (!recovery?.details) return
    draft.value = structuredClone(recovery.details)
    draft.value.decisionNotes ??= {
      speed: draft.value.decisionEvidence?.speed?.note ?? '',
      regulation: draft.value.decisionEvidence?.regulation?.note ?? '',
    }
    recovered.value = true
    advancedOpen.value = true
    edits.remember()
    edits.preview()
    blocked.value = true
    emit('dirty', true)
  },
)

watch(
  [draft, dirty],
  () => emit('draft', dirty.value ? JSON.parse(JSON.stringify(draft.value)) : null),
  { deep: true, flush: 'post' },
)

const { rules: normativeRules } = useNormativeRules()

/** Смена местоположения подставляет значения по умолчанию, не трогая исправленные вручную. */
const location = computed({
  get: () => draft.value.parameters.location,
  set: (to) => {
    const from = draft.value.parameters.location
    draft.value.parameters.location = to
    draft.value.parameters.speedConditions = { road: '', vehicle: '' }
    changeDraftLocation(draft.value, from, normativeRules.value)
    markDirty()
  },
})

const settlementHint = computed(() =>
  draft.value.parameters.location === 'in' ? null : schemeSettlementSuggestion(props.scheme),
)
function applySettlementHint(): void {
  if (props.locked || !settlementHint.value) return
  location.value = 'in'
  finish()
}

function setApproachSpeed(value: string) {
  const previous = draft.value.parameters.approachSpeedKmh
  draft.value.parameters.approachSpeedKmh = value
  changeDraftApproach(draft.value, previous, normativeRules.value)
}

const markList = computed(() =>
  normativeMarks(draftDefaultsFields(draft.value), normativeRules.value),
)
const marks = computed<Record<string, NormativeMarkData>>(() =>
  Object.fromEntries(markList.value.map((item) => [item.field, item])),
)
const hasDeviations = computed(() => markList.value.some((item) => item.state !== 'normative'))
const unconfirmedDefaults = computed(() => {
  const current = draft.value.parameters.location
  if (current === 'auto') return []
  return defaultsParameterIds(current)
    .filter((id) => !normativeRules.value.confirmed[id])
    .map((id) => normativeRules.value.sources[id] ?? id)
    .filter((source, index, all) => all.indexOf(source) === index)
})

/** Промежуточные ступени в населённом пункте строит шаблон — показываем, какими они будут. */
const settlementStepsText = computed(() => {
  const { location: current, approachSpeedKmh, speedStagesKmh } = draft.value.parameters
  if (current !== 'in') return ''
  const approach = draftNumber(approachSpeedKmh)
  const zone = draftNumber(speedStagesKmh[2])
  if (approach === null || zone === null) return ''
  const steps = settlementSteps(approach, zone, normativeRules.value.speedStepKmh)
  return `Знаки 3.24 на подходе: ${[...steps, zone].join(' → ')} км/ч (промежуточные ступени строятся с шагом не более ${normativeRules.value.speedStepKmh} км/ч).`
})

function restore(item: NormativeMarkData): void {
  if (props.locked) return
  if (item.field === 'parameters.approachSpeedKmh') {
    setApproachSpeed(String(item.normative))
    finish()
    return
  }
  const [, group, key] = item.field.split('.')
  if (group === 'signSize' && typeof item.normative === 'string')
    draft.value.parameters.signSize = item.normative as Scheme['parameters']['signSize']
  else if (group === 'signDistancesMetres')
    draft.value.parameters.signDistancesMetres[key as DistanceField] = String(item.normative)
  else if (group === 'speedStagesKmh')
    draft.value.parameters.speedStagesKmh[Number(key)] = String(item.normative)
  finish()
}

function restoreAll(): void {
  if (props.locked) return
  resetDraftToNormative(draft.value, normativeRules.value)
  finish()
}

/** Профиль переезда по введённым, ещё не применённым данным формы. */
const advice = computed(() => regulationPreview(props.scheme, draft.value, normativeRules.value))
const front = computed(() =>
  workFrontView(props.scheme, draft.value.parameters.workZones, normativeRules.value),
)
let editCancelled = false
function applyEdit(scheme: Scheme): boolean {
  editCancelled = false
  emit('apply', scheme, () => {
    editCancelled = true
    draft.value = edits.refresh(createSchemeDetailsDraft(props.scheme))!
    status.value = 'Пересборка отменена.'
  })
  return !editCancelled
}
function switchPartial(): void {
  if (props.locked || blocked.value || !front.value.canSwitchToPartial) return
  if (!applyEdit(switchToPartialB34(props.scheme, normativeRules.value))) return
  status.value =
    'Выбрана Б.34 с частичным фронтом. Сплошной фронт при этой длине недоступен. Проверьте размеры, способ пропуска и перестроенный лист.'
}
function switchSolid(): void {
  if (props.locked || blocked.value || !front.value.canSwitchToSolid) return
  if (!applyEdit(switchToSolidB33(props.scheme, normativeRules.value))) return
  status.value =
    'Выбрана Б.33 со сплошным фронтом. Проверьте размеры, способ пропуска и перестроенный лист.'
}
function switchTemplate(): void {
  if (props.locked || blocked.value || !front.value.ruleTemplate) return
  if (!applyEdit(switchTemplateToRule(props.scheme, normativeRules.value))) return
  status.value =
    'Вариант сменён по правилу проекта. Собранный шаблон перестраивается под новый вариант (итог — ниже); если шаблон ещё не собирали, соберите его на этапе 3. Сохраните проект.'
}

const { taperOffer, taperUndo, applyTaperOffer, undoTaperOffer } = useTaperSuggestion(
  props,
  draft,
  normativeRules,
  (message) => {
    if (finish() && message) status.value = message
  },
)

function applyAdvice(): void {
  if (props.locked || !advice.value.mode || !advice.value.verified) return
  draft.value.parameters.regulation.mode = advice.value.mode
  markDirty()
  draft.value.decisionNotes ??= { speed: '', regulation: '' }
  draft.value.decisionNotes.regulation = advice.value.reasons.join(' ')
  recordDecision('regulation')
}

function selectSpeedConditions(value: SpeedConditions) {
  if (props.locked) return
  draft.value.parameters.speedConditions = value
  markDirty()
}
function applySpeedReference(value: number) {
  if (props.locked) return
  setApproachSpeed(String(value))
  draft.value.decisionNotes ??= { speed: '', regulation: '' }
  if (!draft.value.decisionNotes.speed)
    draft.value.decisionNotes.speed =
      'Выбран справочник скорости по указанному виду дороги и ТС; состав потока и действующие знаки требуют отдельной сверки.'
  recordDecision('speed')
}
const decisionNotes = computed(() => {
  return draft.value.decisionNotes ?? { speed: '', regulation: '' }
})
const evidencePreview = computed(() => {
  try {
    return applySchemeDetails(props.scheme, draft.value, normativeRules.value)
  } catch {
    return props.scheme
  }
})
function recordDecision(kind: 'speed' | 'regulation') {
  if (props.locked) return
  try {
    const candidate = applySchemeDetails(props.scheme, draft.value, normativeRules.value)
    const updated =
      kind === 'speed'
        ? recordSpeedDecision(candidate, normativeRules.value, decisionNotes.value.speed)
        : recordRegulationDecision(candidate, normativeRules.value, decisionNotes.value.regulation)
    draft.value.decisionEvidence = updated.decisionEvidence
    if (finish() && !error.value) status.value = 'Основания записаны в проект.'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось записать основания.'
  }
}

function useHourly(value: string): void {
  if (props.locked) return
  draft.value.parameters.regulation.hourly = value
  finish()
}

function usePu66Front(): void {
  if (props.locked) return
  const maximum = frontLimit(props.scheme)
  const zone = draft.value.parameters.workZones[props.scheme.template.code]
  if (!zone || maximum === null || maximum <= 0) return
  zone.workMetres = String(maximum)
  draft.value.parameters.frontStyle = 'solid'
  draft.value.parameters.frontFromPu66 = true
  draft.value.pu66FrontRequested = true
  finish()
}

function manualFront(): void {
  draft.value.parameters.frontFromPu66 = false
  draft.value.pu66FrontRequested = false
}

function useTypesize(value: Scheme['parameters']['signSize']): void {
  if (props.locked) return
  draft.value.parameters.signSize = value
  finish()
}

function markDirty(): void {
  if (!props.locked) dirty.value = true
}

function finish(event?: Event): boolean {
  if (props.locked) return false
  editCancelled = false
  edits.finish(event)
  return !editCancelled
}

function discard(): void {
  draft.value = edits.refresh(createSchemeDetailsDraft(props.scheme))!
  taperUndo.value = null
  status.value = ''
}

function validateDraft(value: SchemeDetailsDraft): Scheme {
  for (const kind of ['speed', 'regulation'] as const) {
    if (
      value.decisionNotes &&
      value.decisionNotes[kind] !== (value.decisionEvidence?.[kind]?.note ?? '')
    )
      throw new SchemeEditError(
        'Запишите изменённое обоснование кнопкой записи оснований.',
        'decisionEvidence.' + kind,
      )
  }
  return applySchemeDetails(props.scheme, value, normativeRules.value)
}
</script>

<template>
  <section aria-labelledby="details-title">
    <h2 id="details-title" tabindex="-1">{{ heading }}</h2>
    <p class="hint">
      Перейдите в другое поле, чтобы завершить ввод. В однострочном поле можно нажать Enter.
      Изменение можно отменить в действиях с проектом. Собранный черновой шаблон перестраивается по
      новым параметрам, ручные объекты остаются; правки не подтверждают соответствие схемы нормам.
    </p>
    <form
      @submit.prevent
      @focusin="edits.remember"
      @input="edits.preview"
      @change="finish"
      @keydown.enter="finishTextField"
      @focusout="dirty && textControl($event) && finish($event)"
    >
      <fieldset v-if="!mode || mode === 'source'" :disabled="locked">
        <legend>Место работ</legend>
        <HelpLink section="stage-source" />
        <div class="fields">
          <label
            >Участок
            <input
              v-model="draft.parameters.locationText"
              data-field="parameters.locationText"
              type="text"
          /></label>
          <label
            >Направление слева
            <input
              v-model="draft.parameters.directions.left"
              data-field="parameters.directions.left"
              type="text"
          /></label>
          <label
            >Направление справа
            <input
              v-model="draft.parameters.directions.right"
              data-field="parameters.directions.right"
              type="text"
          /></label>
        </div>
      </fieldset>
      <fieldset v-if="!mode || mode === 'geometry'" :disabled="locked">
        <legend>Основное</legend>
        <HelpLink section="stage-geometry" />
        <p class="hint">
          Расстояния вводятся в метрах, скорости — в км/ч. Автоматический выбор по длине фронта:
          {{ front.preview }}. Отгон и буфер не меняют вариант. При смене варианта объекты
          сохраняются; соберите шаблон заново и повторите проверку листа.
        </p>
        <p class="hint">
          Наибольший фронт работ на переезде: {{ normativeRules.frontLimitMetres }} м ({{
            normativeRules.sources['project-front-limit']
          }}). Фронт до {{ normativeRules.b34MaxFrontMetres }} м включительно — Б.34, больше — Б.33.
          Дополнительно фронт ограничен п. 8 закреплённой ПУ-66:
          {{ frontLimit(scheme) ?? 'не указан — обновите связь с заполненной карточкой' }} м. Это
          полная длина ответственности за текущий ремонт, по половине в каждую сторону от оси
          переезда. Для длинного фронта можно явно выбрать Б.34 только с частичным фронтом.
        </p>
        <div v-if="front.ruleTemplate" class="warning" data-variant-mismatch>
          <p>
            Выбран {{ templateLabel(scheme.template.code) }}, а по правилу проекта для этого фронта
            нужен {{ templateLabel(front.ruleTemplate) }}. Проект мог быть сохранён при прежнем
            правиле. Смена варианта сохраняет объекты и снимает отметки проверки; шаблон соберите
            заново на этапе 3.
          </p>
          <button
            type="button"
            :disabled="locked || blocked || dimensionsLocked"
            @click="switchTemplate"
          >
            Сменить вариант на {{ templateLabel(front.ruleTemplate) }}
          </button>
          <p v-if="dirty" class="hint">Завершите или отмените ввод поля.</p>
        </div>
        <div v-if="front.canSwitchToPartial" class="hint">
          <button
            type="button"
            :disabled="locked || blocked || dimensionsLocked"
            @click="switchPartial"
          >
            Выбрать Б.34 с частичным фронтом
          </button>
          <p v-if="dirty">Завершите или отмените ввод поля.</p>
        </div>
        <div v-if="front.canSwitchToSolid" class="hint">
          <button
            type="button"
            :disabled="locked || blocked || dimensionsLocked"
            @click="switchSolid"
          >
            Выбрать Б.33 со сплошным фронтом
          </button>
          <p v-if="dirty">Завершите или отмените ввод поля.</p>
        </div>
        <button
          v-if="(frontLimit(scheme) ?? 0) > 0"
          type="button"
          :disabled="locked || dimensionsLocked"
          @click="usePu66Front"
        >
          Взять фронт из п. 8 ПУ-66
        </button>
        <WorkConditionsFields v-model="draft.parameters.workConditions" />
        <h3>Местоположение, скорость и типоразмер знаков</h3>
        <div v-if="settlementHint" class="advice" data-test="settlement-suggestion">
          <p>
            В названии дороги из ПУ-66 есть «{{ settlementHint.marker }}». Возможно, место работ
            находится в населённом пункте. Это предположение по названию дороги, а не вывод о
            границах населённого пункта.
          </p>
          <button type="button" :disabled="locked" @click="applySettlementHint">
            Подтвердить: в населённом пункте
          </button>
        </div>
        <div class="fields with-marks">
          <label
            ><span class="caption">Местоположение</span>
            <select v-model="location" data-field="parameters.location">
              <option value="auto" disabled>Не определено</option>
              <option value="in">В населённом пункте</option>
              <option value="out">Вне населённого пункта</option>
            </select>
          </label>
          <label
            ><span class="caption">Разрешённая скорость на подходе, км/ч</span>
            <input
              v-model="draft.parameters.approachSpeedKmh"
              @change="
                changeDraftApproach(
                  draft,
                  String(scheme.parameters.approachSpeedKmh ?? ''),
                  normativeRules,
                )
              "
              data-field="parameters.approachSpeedKmh"
              inputmode="decimal"
              type="text"
            />
            <NormativeMark :mark="marks['parameters.approachSpeedKmh']" @restore="restore" />
          </label>
          <label
            ><span class="caption">Типоразмер знаков</span>
            <select v-model="draft.parameters.signSize" data-field="parameters.signSize">
              <option value="auto">Уточнить</option>
              <option value="I">I</option>
              <option value="II">II</option>
              <option value="III">III</option>
              <option value="IV">IV (работы на дорогах IА, IБ)</option>
            </select>
            <NormativeMark :mark="marks['parameters.signSize']" @restore="restore" />
          </label>
        </div>
        <h3>Условия и решение составителя</h3>
        <div class="fields">
          <label
            >Вид фронта работ
            <select
              v-model="draft.parameters.frontStyle"
              data-field="parameters.frontStyle"
              @change="draft.pu66FrontRequested = false"
            >
              <option value="part">Частичный</option>
              <option value="solid" :disabled="front.solidFrontDisabled">Сплошной</option>
            </select>
          </label>
          <p v-if="front.solidFrontDisabled" class="hint">
            При фронте свыше {{ normativeRules.b34MaxFrontMetres }} м для Б.34 доступен только
            частичный фронт. Для сплошного выберите Б.33.
          </p>

          <label
            >Интенсивность, авт./ч (по данным составителя)
            <input
              v-model="draft.parameters.regulation.hourly"
              data-field="parameters.regulation.hourly"
              type="text"
            />
          </label>
        </div>
        <div class="checks">
          <label class="checkbox"
            ><input :checked="draft.parameters.frontFromPu66" type="checkbox" disabled />
            Фронт взят из ПУ-66 (проверьте размер на месте)
          </label>
          <label class="checkbox"
            ><input
              v-model="draft.parameters.regulation.vis"
              data-field="parameters.regulation.vis"
              type="checkbox"
            />
            Видимость встречного автомобиля ограничена
          </label>
          <label class="checkbox"
            ><input v-model="draft.parameters.regulation.straight" type="checkbox" />
            Прямой участок; регулировщик виден с обоих концов рабочей зоны
          </label>
        </div>
        <div class="fields">
          <label
            >Регулирование Б.34
            <select
              v-model="draft.parameters.regulation.mode"
              data-field="parameters.regulation.mode"
              :aria-describedby="
                scheme.template.code === 'b34' ? 'regulation-advice-title' : undefined
              "
            >
              <option value="auto">Решение не принято</option>
              <option value="signs">Знаки приоритета</option>
              <option value="one">Один регулировщик</option>
              <option value="two">Два регулировщика</option>
            </select>
          </label>
        </div>
        <section
          v-if="scheme.template.code === 'b34'"
          class="advice"
          :class="{ unverified: !advice.verified }"
          aria-labelledby="regulation-advice-title"
          aria-live="polite"
        >
          <h3 id="regulation-advice-title">
            {{
              advice.verified
                ? 'Рекомендация по подтверждённым нормативным параметрам'
                : 'Подсказка с неподтверждёнными параметрами'
            }}:
            {{ advice.mode ? regulationModeLabels[advice.mode] : 'требуется проверка условий' }}
          </h3>
          <p v-for="reason in advice.reasons" :key="reason">{{ reason }}</p>
          <p v-for="warning in advice.warnings" :key="warning" class="warning">{{ warning }}</p>
          <button
            v-if="
              advice.verified && advice.mode && advice.mode !== draft.parameters.regulation.mode
            "
            type="button"
            :disabled="locked"
            @click="applyAdvice"
          >
            Выбрать: {{ regulationModeLabels[advice.mode] }}
          </button>
          <p class="hint">
            {{
              advice.verified
                ? 'Рекомендация считается по введённым данным и ничего не выбирает сама; решение и его обоснование остаются за составителем.'
                : `Не подтверждены: ${advice.unconfirmed.join('; ')}. Для них действуют значения прототипа. Подтвердите параметры по текстам ОДМ и ГОСТ Р 58350 в «Реестры» → «Нормативные параметры»; до этого способ пропуска выберите сами в поле «Регулирование Б.34».`
            }}
          </p>
        </section>
        <Pu66NormsPanel
          v-if="scheme.crossing.source === 'local-pu66'"
          :reference-id="scheme.crossing.referenceId"
          :pinned-revision="scheme.crossing.snapshot.revision"
          :location="draft.parameters.location"
          :locked="locked"
          @hourly="useHourly"
          @typesize="useTypesize"
        />
        <p v-if="dimensionsLocked" role="status">
          Слой «Размеры» заблокирован. Разблокируйте его в разделе «Знаки и объекты».
        </p>
        <WorkZoneFields
          v-for="code in zoneCodes"
          :key="code"
          :code="code"
          v-model="draft.parameters.workZones[code]"
          :locked="locked || dimensionsLocked"
          @edited="finish"
          @manual-front="manualFront"
        >
          <p
            v-if="code === 'b34' && draft.parameters.workZones.b34 && (taperOffer || taperUndo)"
            class="hint taper-offer"
            role="status"
          >
            <template v-if="taperOffer">
              {{ taperOffer.text }}
              <button type="button" :disabled="locked" @click="applyTaperOffer">
                Подставить отвод {{ decimalComma(taperOffer.metres) }} м
              </button>
            </template>
            <template v-if="taperUndo">
              Отвод заменён: было
              {{ taperUndo.previous.trim() ? `${taperUndo.previous} м` : 'пусто' }}.
              <button type="button" :disabled="locked" @click="undoTaperOffer">
                Вернуть прежний отвод
              </button>
            </template>
          </p>
        </WorkZoneFields>
      </fieldset>
      <details
        v-if="!mode || mode === 'geometry'"
        class="advanced-geometry"
        :open="advancedOpen"
        @toggle="advancedOpen = ($event.currentTarget as HTMLDetailsElement).open"
      >
        <summary>Дополнительно</summary>
        <fieldset :disabled="locked">
          <legend>Скорость, расстояния и основания решений</legend>
          <HelpLink section="stage-geometry" />
          <PddSpeedReference
            :location="draft.parameters.location"
            :rules="normativeRules"
            :locked="locked"
            :selection="draft.parameters.speedConditions ?? { road: '', vehicle: '' }"
            @select="selectSpeedConditions"
            @apply="applySpeedReference"
          />
          <details class="decision-evidence">
            <summary>Обоснование решений и источники</summary>
            <p>
              Запись сохраняет текущие условия и нормативные основания. Для ручного решения укажите
              фактические ограничения и причину выбора. Запишите основания и сохраните проект.
            </p>
            <label
              >Обоснование скорости
              <textarea
                v-model="decisionNotes.speed"
                data-field="decisionEvidence.speed"
                maxlength="5000"
                :disabled="locked"
              />
            </label>
            <button type="button" :disabled="locked" @click="recordDecision('speed')">
              Записать основания скорости
            </button>
            <label
              >Обоснование регулирования
              <textarea
                v-model="decisionNotes.regulation"
                data-field="decisionEvidence.regulation"
                maxlength="5000"
                :disabled="locked"
              />
            </label>
            <button type="button" :disabled="locked" @click="recordDecision('regulation')">
              Записать основания регулирования
            </button>
            <DecisionEvidencePanel :scheme="evidencePreview" :rules="normativeRules" />
          </details>
          <p class="hint">
            Расстояния и ступени скорости подставляются по нормативным значениям: при выборе
            местоположения и при смене разрешённой скорости. Любое значение можно исправить под
            местные условия — оно сохранится и будет помечено как изменённое.
          </p>
          <p v-if="draft.parameters.location === 'auto'" class="hint warning">
            Выберите местоположение — от него зависят расстояния до знаков и ступени скорости.
          </p>
          <template v-else>
            <h3>Расстояния от стоек до начала работ, м</h3>
            <div class="fields with-marks pairs">
              <label v-for="field in distanceFields[draft.parameters.location]" :key="field"
                ><span class="caption">{{ distanceTitles[field] }}</span>
                <input
                  v-model="draft.parameters.signDistancesMetres[field]"
                  :data-field="`parameters.signDistancesMetres.${field}`"
                  type="text"
                  inputmode="decimal"
                />
                <NormativeMark
                  :mark="marks[`parameters.signDistancesMetres.${field}`]"
                  @restore="restore"
                />
              </label>
            </div>
          </template>
          <h3>Ступени скорости 3.24, км/ч</h3>
          <div class="fields compact with-marks">
            <label
              v-for="index in draft.parameters.location === 'in' ? [2] : [0, 1, 2]"
              :key="index"
              ><span class="caption">{{ speedTitles[index] }}</span>
              <input
                v-model="draft.parameters.speedStagesKmh[index]"
                :data-field="`parameters.speedStagesKmh.${index}`"
                type="text"
                inputmode="decimal"
              />
              <NormativeMark
                :mark="marks[`parameters.speedStagesKmh.${index}`]"
                @restore="restore"
              />
            </label>
          </div>
          <p v-if="settlementStepsText" class="hint">{{ settlementStepsText }}</p>
          <div v-if="Object.keys(marks).length || unconfirmedDefaults.length" class="normative">
            <button v-if="hasDeviations" type="button" :disabled="locked" @click="restoreAll">
              Вернуть все нормативные значения
            </button>
            <p v-if="unconfirmedDefaults.length" class="hint">
              Не подтверждены: {{ unconfirmedDefaults.join('; ') }}. Пока действуют значения
              прототипа; подтвердите их в «Реестры» → «Нормативные параметры».
            </p>
          </div>
          <label class="checkbox">
            <input
              v-model="draft.parameters.yellowTemporarySigns"
              data-field="parameters.yellowTemporarySigns"
              type="checkbox"
            />
            Жёлтый фон временных знаков
          </label>
        </fieldset>
      </details>

      <fieldset v-if="!mode || mode === 'title'" :disabled="locked">
        <legend>Редакция примечаний примыканий</legend>
        <HelpLink section="stage-review" />
        <label
          >Собственные примечания примыканий (по одному на строке; пусто — автоматический
          текст)<textarea
            v-model="draft.roadNotesText"
            data-field="roadLayout.notes.text"
            rows="4"
            maxlength="5000"
          />
        </label>
        <label
          ><input
            v-model="draft.roadNotesReviewed"
            data-field="roadNotesReviewed"
            type="checkbox"
          />
          Подтверждаю редакцию примечаний для текущих условий</label
        >
      </fieldset>
      <DetailsTitleFields
        v-if="!mode || mode === 'title'"
        v-model="draft.titleBlock"
        :locked="locked"
        @edited="finish"
      />

      <FieldIssue :message="error" :field="errorField" :view="mode" />
      <p v-if="status" class="hint" role="status">{{ status }}</p>
      <p
        v-if="templateNotice && !dirty"
        :class="templateNoticeError ? 'error' : 'hint'"
        :role="templateNoticeError ? 'alert' : 'status'"
        data-test="template-notice"
      >
        {{ templateNotice }}
      </p>
      <div class="actions">
        <button v-if="recovered" type="button" :disabled="locked" @click="finish()">
          Применить восстановленный ввод
        </button>
        <button type="button" :disabled="locked || !dirty" @click="discard">Отменить ввод</button>
      </div>
    </form>
  </section>
</template>

<style scoped src="../styles/scheme-details-fields.css" />
<style scoped>
.normative {
  margin: 0.6rem 0;
}
.normative button {
  margin-bottom: 0.3rem;
}
.warning {
  color: var(--color-warning-text);
}
.advice,
.decision-evidence {
  margin: 0.8rem 0 1rem;
  padding: 0.7rem 0.9rem;
  border-left: 4px solid var(--color-success-text);
  background: var(--color-success-surface);
}
.advice h3,
.decision-evidence h3 {
  margin: 0 0 0.4rem;
}
.advice p,
.decision-evidence p {
  margin: 0.3rem 0;
  line-height: 1.45;
}
.advice.unverified {
  border-left-color: var(--color-warning-text);
  background: var(--color-warning-surface);
}
.advice .warning {
  color: var(--color-warning-text);
}
h2 {
  margin: 0 0 1rem;
  font-size: 1.4rem;
}
.error {
  color: var(--color-danger-text);
  font-weight: 600;
}
.fields.compact {
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
}
/* Предложение отвода — под полями размеров зоны Б.34. */
.taper-offer {
  margin: 0.6rem 0 0;
}
.taper-offer button {
  margin-left: 0.4rem;
}
/*
 * Поля с пометкой норматива: подпись, поле и пометка — три строки общей сетки, поэтому поля
 * стоят на одной линии при подписях разной длины и при пометках разной высоты.
 */
.fields.with-marks > label {
  display: grid;
  grid-row: span 3;
  grid-template-rows: subgrid;
  grid-template-columns: minmax(0, 1fr);
  justify-content: stretch;
  row-gap: 0.3rem;
}
.fields.with-marks > label > .caption {
  align-self: end;
}
.fields.pairs {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
@media (max-width: 36rem) {
  .fields.pairs {
    grid-template-columns: minmax(0, 1fr);
  }
}
.checkbox {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 1rem 0;
}
.checks {
  display: flex;
  flex-wrap: wrap;
  gap: 0 1.5rem;
}
.checks .checkbox {
  margin: 0.8rem 0;
}
.advanced-geometry > summary {
  cursor: pointer;
  font-weight: 700;
  padding-block: 0.6rem;
}
</style>
