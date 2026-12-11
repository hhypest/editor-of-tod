<script setup lang="ts">
import { postCompositions } from '../domain/template-placements'
import { layerEditable, placementLayer, type SheetLayers } from '../presentation/sheet-layers'
import HelpLink from './HelpLink.vue'
import { useFieldEdits, finishTextField, textControl } from '../composables/useFieldEdits'
import FieldIssue from './FieldIssue.vue'
import SignPalette from './SignPalette.vue'
import { checkPlacementSigns } from '../presentation/placement-signs'
import { listSigns, type SignSummary } from '../services/local-signs'
import { computed, onMounted, ref, watch } from 'vue'
import {
  createPlacementDraft,
  newSignDraft,
  newSymbolDraft,
  newTextDraft,
  PlacementEditError,
  removePlacement,
  restoreRoadPlacement,
  savePlacement,
  type PlacementDraft,
} from '../domain/edit-placements'
import type { DistanceMarker, Scheme } from '../domain/model'
import { distanceFields, distanceTitles } from '../domain/normative-defaults'
import { decimalComma } from '../domain/number-format'
import { anchorCoordinates } from '../domain/placement-workspace'
import { drawableWithoutImage, signImageCode } from '../domain/sign-code'
import { createRoadObjectLinkDraft } from '../domain/road-object-link-draft'
import RoadObjectLinkFields from './RoadObjectLinkFields.vue'
import ExcludedRoadPosts from './ExcludedRoadPosts.vue'
import SignPreview from './SignPreview.vue'
import {
  anchorLabels,
  elementLabels,
  placementTitle,
  sideLabels,
  standLabels,
} from '../domain/placement-labels'

const props = defineProps<{
  scheme: Scheme
  locked?: boolean
  layers?: SheetLayers
  selectedPlacementId: number | null
  recovery?: { placement: PlacementDraft | null } | null
}>()
const emit = defineEmits<{
  apply: [scheme: Scheme]
  dirty: [blocked: boolean, editing?: boolean]
  select: [id: number | null]
  draft: [value: PlacementDraft | null]
}>()
function visibleObject(p: Scheme['placements'][number]) {
  const layer = placementLayer(p)
  return !layer || props.layers?.[layer].visible !== false
}
const visibleObjects = computed(() => props.scheme.placements.filter(visibleObject))
const selectedId = ref<number | null>(props.selectedPlacementId)
const detached = computed(() =>
  props.scheme.roadLayout.detached?.find((item) => item.placementId === selectedId.value),
)
const calculation = computed(
  () =>
    props.scheme.roadLayout.links.find((link) => link.placementId === selectedId.value)
      ?.calculation,
)
const initialPlacement = props.scheme.placements.find(
  (placement) => placement.id === props.selectedPlacementId,
)
const draft = ref<PlacementDraft | null>(
  initialPlacement ? createPlacementDraft(initialPlacement, props.scheme.roadLayout) : null,
)
const draftEditable = computed(
  () => !draft.value || layerEditable(props.layers, placementLayer(draft.value)),
)
const dirty = ref(false)
// Creating an object and assigning its node, branch and installation form a single operation.
const compound = ref(false)
const recovered = ref(false)
const blocked = ref(false)
function originalDraft() {
  const post = props.scheme.placements.find((p) => p.id === selectedId.value)
  return post ? createPlacementDraft(post, props.scheme.roadLayout) : null
}
const edits = useFieldEdits<PlacementDraft>({
  read: () => draft.value,
  base: originalDraft,
  scheme: () => props.scheme,
  validate: validateDraft,
  commit(scheme) {
    const id = draft.value?.id ?? props.scheme.nextPlacementId
    selectedId.value = id
    emit('select', id)
    emit('apply', scheme)
    status.value = `Объект ${id} записан в проект.`
  },
  pending(pending, lock) {
    dirty.value = pending
    blocked.value = lock
    if (!pending) {
      compound.value = false
      recovered.value = false
    }
    emit('dirty', lock, pending && !lock)
  },
})
const { message: error, field: errorField } = edits
const status = ref('')
const catalogUnavailable = ref(false)
const catalog = ref<SignSummary[]>([])
const knownCodes = computed(() => new Set(catalog.value.map((sign) => sign.code)))
/** Для предпросмотра — также закреплённые в проекте редакции: вид совпадает с листом. */
const previewCodes = computed(
  () => new Set([...knownCodes.value, ...Object.keys(props.scheme.signImages.revisions)]),
)
/** Знак можно показать: есть PNG (с учётом 3.24_50 → 3.24) или программа его дорисует. */
function showable(code: string): boolean {
  return (
    previewCodes.value.has(signImageCode(code, previewCodes.value)) || drawableWithoutImage(code)
  )
}
const currentCodes = computed(() =>
  draft.value?.kind === 'sign-post'
    ? draft.value.signCodes
        .split(/[,;\n]/)
        .map((code) => code.trim())
        .filter(Boolean)
    : [],
)

onMounted(async () => {
  try {
    catalog.value = await listSigns()
  } catch {
    catalogUnavailable.value = true
  }
})

watch(
  () => props.scheme,
  (scheme) => {
    const selected =
      scheme.placements.find((placement) => placement.id === selectedId.value) ??
      visibleObjects.value[0]
    selectedId.value = selected?.id ?? null
    if (selectedId.value !== props.selectedPlacementId) emit('select', selectedId.value)
    draft.value = edits.refresh(originalDraft())
  },
)

watch(
  () => props.recovery,
  (recovery) => {
    if (!recovery?.placement) return
    draft.value = structuredClone(recovery.placement)
    if (
      draft.value?.kind === 'sign-post' &&
      !draft.value.roadLink &&
      props.scheme.roadLayout.nodes.length
    ) {
      draft.value.roadLink = createRoadObjectLinkDraft(
        props.scheme.roadLayout.links.find((link) => link.placementId === draft.value?.id),
      )
    }
    if (
      draft.value?.kind === 'sign-post' &&
      draft.value.roadLink &&
      !draft.value.roadLink.branchPlacement
    )
      draft.value.roadLink.branchPlacement = createRoadObjectLinkDraft(
        props.scheme.roadLayout.links.find((link) => link.placementId === draft.value?.id),
      ).branchPlacement
    selectedId.value = recovery.placement.id
    const base = originalDraft()
    compound.value =
      !base ||
      (draft.value.kind === 'sign-post' &&
        base.kind === 'sign-post' &&
        JSON.stringify(base.roadLink) !== JSON.stringify(draft.value.roadLink))
    recovered.value = true
    if (!compound.value) edits.preview()
    dirty.value = true
    blocked.value = true
    emit('dirty', true)
    edits.remember()
  },
)

watch(
  [draft, dirty],
  () => emit('draft', dirty.value && draft.value ? JSON.parse(JSON.stringify(draft.value)) : null),
  { deep: true, flush: 'post' },
)

watch(
  () => props.selectedPlacementId,
  (id) => {
    if (id === null || id === selectedId.value || dirty.value) return
    selectPlacement(id)
  },
)

/** Поля расстояний этапа 2 для местоположения проекта; пока оно не выбрано — все. */
const distanceOptions = computed<DistanceMarker[]>(() => {
  const location = props.scheme.parameters.location
  return location === 'auto'
    ? [...distanceFields.out, ...distanceFields.in]
    : [...distanceFields[location]]
})

function distanceValue(field: DistanceMarker): string {
  const metres = props.scheme.parameters.signDistancesMetres[field]
  return metres === null ? ' — не заполнено' : ` — ${decimalComma(metres)} м`
}

/** Знаки подхода слева стоят под дорогой, справа — над ней: сторона следует за подходом. */
function approachChanged(): void {
  if (draft.value?.kind !== 'sign-post') return
  draft.value.side = draft.value.approach === 'left' ? 'down' : 'up'
  draft.value.stand = draft.value.approach === 'left' ? 'left' : 'right'
}

function markDirty(): void {
  if (props.locked) return
  edits.clear()
  status.value = ''
  dirty.value = true
  blocked.value = true
  emit('dirty', true)
}

function selectPlacement(id: number): void {
  if (blocked.value || props.locked) return
  const selected = props.scheme.placements.find((placement) => placement.id === id)
  if (!selected) return
  selectedId.value = id
  draft.value = createPlacementDraft(selected, props.scheme.roadLayout)
  emit('select', id)
  error.value = ''
  status.value = ''
}

function createNew(kind: 'sign-post' | 'text' | 'reg' | 'car' | 'cone' | 'complex' | 'pit'): void {
  if (blocked.value || props.locked) return
  selectedId.value = null
  const anchor = anchorCoordinates(props.scheme)
  draft.value =
    kind === 'sign-post'
      ? newSignDraft('left')
      : kind === 'text'
        ? newTextDraft()
        : newSymbolDraft(
            kind,
            kind === 'reg' ? anchor.L0 - 30 : anchor.Z0,
            kind === 'reg' ? 350 : 465,
          )
  if (draft.value?.kind === 'sign-post' && props.scheme.roadLayout.nodes.length)
    draft.value.roadLink = createRoadObjectLinkDraft()
  compound.value = true
  markDirty()
}

function discard(): void {
  draft.value = edits.refresh(originalDraft())
  status.value = ''
}

function setComposition(codes: string[]): void {
  if (draft.value?.kind !== 'sign-post' || props.locked || !codes.length) return
  draft.value.signCodes = codes.join(', ')
  if (compound.value) markDirty()
  else edits.finish()
}

function appendCode(code: string): void {
  if (draft.value?.kind !== 'sign-post' || props.locked) return
  draft.value.signCodes = draft.value.signCodes.trim()
    ? `${draft.value.signCodes.trim()}, ${code}`
    : code
  if (compound.value) markDirty()
  else edits.finish()
}

function edit(event: Event, complete: boolean): void {
  if (props.locked) return
  if (event.target instanceof Element && event.target.closest('[data-road-object-link]'))
    compound.value = true
  if (compound.value) markDirty()
  else if (complete) edits.finish(event)
  else edits.preview(event)
}

function finishPropertyInput(event: FocusEvent): void {
  if (!dirty.value || props.locked) return
  if (!compound.value) {
    if (textControl(event)) edit(event, true)
    return
  }
  // Keep the node, branch and installation together while moving between their controls.
  const form = event.currentTarget
  if (
    draft.value?.id != null &&
    !recovered.value &&
    form instanceof HTMLFormElement &&
    event.relatedTarget instanceof Node &&
    !form.contains(event.relatedTarget)
  ) {
    edits.finish(undefined, false)
  }
}

function validateDraft(value: PlacementDraft): Scheme {
  checkPlacementSigns(value, knownCodes.value)
  return savePlacement(props.scheme, value, compound.value ? 'object' : 'field')
}

function removeSelected(): void {
  if (selectedId.value === null || blocked.value || props.locked) return
  try {
    const id = selectedId.value
    const updated = removePlacement(props.scheme, id)
    selectedId.value = null
    draft.value = null
    status.value = updated.roadObjectExclusions?.objects.some((item) => item.post.id === id)
      ? `Стойка ${id} исключена с листа и сохранена в проекте. Её можно восстановить ниже или отменить действие.`
      : `Объект ${id} удалён из проекта. Действие можно отменить.`
    error.value = ''
    emit('select', updated.placements[0]?.id ?? null)
    emit('apply', updated)
  } catch (cause) {
    error.value = cause instanceof PlacementEditError ? cause.message : 'Не удалось удалить объект.'
  }
}
function restoreExcluded(id: number) {
  if (blocked.value || props.locked) return
  try {
    const updated = restoreRoadPlacement(props.scheme, id)
    selectedId.value = id
    draft.value = createPlacementDraft(
      updated.placements.find((item) => item.id === id)!,
      updated.roadLayout,
    )
    error.value = ''
    status.value = `Стойка ${id} восстановлена из сохранённых данных. Проверьте положение на листе.`
    emit('select', id)
    emit('apply', updated)
  } catch (cause) {
    error.value =
      cause instanceof PlacementEditError ? cause.message : 'Не удалось восстановить стойку.'
  }
}
</script>

<template>
  <section aria-labelledby="placements-title">
    <HelpLink section="stage-objects" />
    <h2 id="placements-title">Объекты проекта</h2>
    <p class="hint">
      Выберите объект для изменения свойств или добавьте стойку, надпись или условное обозначение. У
      стойки задаётся расстояние до начала работ в метрах: её место на листе и подпись следуют из
      него. Остальные объекты и стойки без расстояния стоят по условным координатам листа. После
      ручной правки автоматический объект становится ручным. В полном плане примыканий
      перетаскивание меняет только условное положение; метры задаются в свойствах.
    </p>
    <p v-if="locked" class="hint" role="status">Завершите или отмените ввод в открытой форме.</p>
    <div class="actions">
      <button
        type="button"
        :disabled="blocked || locked || !layerEditable(layers, 'signs')"
        @click="createNew('sign-post')"
      >
        Добавить стойку
      </button>
      <button
        type="button"
        :disabled="blocked || locked || !layerEditable(layers, 'notes')"
        @click="createNew('text')"
      >
        Добавить надпись
      </button>
      <button type="button" :disabled="blocked || locked" @click="createNew('reg')">
        Добавить регулировщика
      </button>
      <button type="button" :disabled="blocked || locked" @click="createNew('car')">
        Добавить машину прикрытия
      </button>
      <button
        type="button"
        :disabled="blocked || locked || !layerEditable(layers, 'cones')"
        @click="createNew('cone')"
      >
        Добавить конус
      </button>
      <button type="button" :disabled="blocked || locked" @click="createNew('pit')">
        Добавить место работ
      </button>
      <button type="button" :disabled="blocked || locked" @click="createNew('complex')">
        Добавить переносной комплекс
      </button>
    </div>

    <div class="workspace">
      <nav aria-label="Объекты открытого проекта" class="object-list">
        <p v-if="!visibleObjects.length" class="hint">Объектов пока нет.</p>
        <button
          v-for="item in visibleObjects"
          :key="item.id"
          type="button"
          :data-placement-choice="item.id"
          :aria-pressed="selectedId === item.id"
          :disabled="blocked || locked"
          @click="selectPlacement(item.id)"
        >
          № {{ item.id }} · {{ placementTitle(item) }}
        </button>
      </nav>

      <p v-if="draft && !draftEditable" role="status">
        Для правки объекта покажите и разблокируйте его слой.
      </p>
      <form
        v-if="draft && draftEditable"
        class="properties"
        :inert="locked"
        @submit.prevent="compound && !locked && edits.finish(undefined, false)"
        @focusin="edits.remember"
        @keydown.enter="finishTextField"
        @focusout="finishPropertyInput"
        @input="edit($event, false)"
        @change="edit($event, true)"
      >
        <HelpLink section="stage-objects" />
        <h3>{{ draft.id === null ? 'Новый объект' : `Свойства объекта № ${draft.id}` }}</h3>
        <p v-if="detached" role="status" data-detached-road-post>
          Связь с узлом № {{ detached.nodeId }} снята. Ручные данные, положение и поворот сохранены.
          Для новой связи выберите узел в свойствах.
        </p>
        <p v-if="calculation" class="hint" :data-calculation-state="calculation.state">
          {{ calculation.state === 'automatic' ? 'Расчётная раскладка' : 'Изменена вручную' }}:
          <template v-if="calculation.ruleId === 'project-tee-transfer-v1'"
            >перенос на обе ветви по решению Д4, исходная стойка №
            {{ calculation.sourcePlacementId }}.</template
          >
          <template v-else
            >предупреждение примыкания по решениям Д3/Д9; замер установки независим.</template
          >
          Ручные изменения сохраняются; новый вариант выбирается в предложениях.
        </p>
        <p v-else-if="draft.id !== null" class="hint">
          {{
            scheme.placements.find((item) => item.id === draft?.id)?.generatedByTemplate
              ? 'Создан шаблоном: после изменения будет ручным.'
              : 'Ручной объект.'
          }}
        </p>
        <template
          v-if="
            draft.kind === 'sign-post' && !draft.roadLink?.branchPlacement?.enabled && !detached
          "
        >
          <div class="fields distance-fields">
            <label
              >Расстояние до начала работ
              <select v-model="draft.distanceMode" data-field="placement.distanceMode">
                <option value="own">Своё значение</option>
                <option v-for="field in distanceOptions" :key="field" :value="field">
                  Поле этапа 2: {{ distanceTitles[field] }}{{ distanceValue(field) }}
                </option>
                <option value="none">Без расстояния (условная координата)</option>
              </select>
            </label>
            <label v-if="draft.distanceMode === 'own'"
              >Расстояние, м
              <input
                v-model="draft.distanceMetres"
                type="text"
                inputmode="decimal"
                data-field="placement.distanceMetres"
              />
            </label>
            <label v-if="draft.distanceMode !== 'none'"
              >Подход
              <select
                v-model="draft.approach"
                data-field="placement.approach"
                @change="approachChanged"
              >
                <option value="left">Слева от места работ</option>
                <option value="right">Справа от места работ</option>
              </select>
            </label>
          </div>
          <p v-if="draft.distanceMode !== 'none'" class="hint">
            {{
              draft.distanceMode === 'own'
                ? 'Место стойки на листе и подпись на выноске следуют из этого числа. Лист без масштаба: стойки идут по порядку расстояний.'
                : 'Стойка следует за полем этапа 2: измените его там — стойка и подпись изменятся здесь. Чтобы задать расстояние только этой стойке, выберите «Своё значение».'
            }}
          </p>
        </template>
        <div
          v-if="draft.kind !== 'sign-post' || !draft.roadLink?.branchPlacement?.enabled"
          class="fields position-fields"
        >
          <template v-if="draft.kind !== 'sign-post' || draft.distanceMode === 'none'">
            <label
              >Привязка
              <select v-model="draft.anchor" data-field="placement.anchor">
                <option v-for="(label, anchor) in anchorLabels" :key="anchor" :value="anchor">
                  {{ label }}
                </option>
              </select>
            </label>
            <label
              >X <input v-model="draft.x" data-field="placement.x" type="text" inputmode="decimal"
            /></label>
          </template>
          <label
            >{{
              draft.kind === 'sign-post' && draft.distanceMode !== 'none'
                ? 'Сдвиг по вертикали'
                : 'Y'
            }}
            <input v-model="draft.y" data-field="placement.y" type="text" inputmode="decimal"
          /></label>
        </div>

        <template v-if="draft.kind === 'sign-post'">
          <div class="fields">
            <label
              >Сторона
              <select v-model="draft.side" data-field="placement.side">
                <option v-for="(label, side) in sideLabels" :key="side" :value="side">
                  {{ label }}
                </option>
              </select>
            </label>
            <label
              >Опора
              <select v-model="draft.stand" data-field="placement.stand">
                <option v-for="(label, stand) in standLabels" :key="stand" :value="stand">
                  {{ label }}
                </option>
              </select>
            </label>
            <label v-if="draft.distanceMode === 'none'"
              >Подпись на выноске
              <input v-model="draft.distanceLabel" data-field="placement.distanceLabel" type="text"
            /></label>
          </div>
          <RoadObjectLinkFields
            v-if="draft.roadLink"
            v-model="draft.roadLink"
            :layout="scheme.roadLayout"
            :calculated="Boolean(calculation)"
          />
          <label
            >Коды знаков через запятую
            <textarea
              v-model="draft.signCodes"
              data-field="placement.signCodes"
              rows="2"
              placeholder="Например, 1.25, 3.24_40_ж"
            />
          </label>
          <fieldset>
            <legend>Заменить состав стойки</legend>
            <button
              v-for="preset in postCompositions(
                scheme.parameters,
                draft.distanceMode === 'none'
                  ? draft.side === 'down'
                    ? 'left'
                    : 'right'
                  : draft.approach,
              )"
              :key="preset.title"
              type="button"
              :disabled="locked || !preset.codes.length"
              @click="setComposition(preset.codes)"
            >
              {{ preset.title }} ·
              {{ preset.codes.join(' + ') || 'Укажите целую скорость на этапе 2' }}
            </button>
          </fieldset>
          <div v-if="currentCodes.length" class="previews">
            <figure v-for="(code, index) in currentCodes" :key="`${index}-${code}`">
              <div v-if="!showable(code)" class="missing">Нет PNG в локальном каталоге</div>
              <SignPreview
                v-else
                :code="code"
                :known="previewCodes"
                :revisions="scheme.signImages.revisions"
                :height="56"
              />
              <figcaption>{{ code }}</figcaption>
            </figure>
          </div>
          <SignPalette
            v-if="compound || blocked"
            heading-tag="h4"
            :signs="catalog"
            :locked="locked"
            :unavailable="catalogUnavailable"
            @choose="appendCode"
          />
          <a v-else href="#workspace-sign-palette">Выбрать знак в палитре</a>
        </template>
        <template v-else>
          <p>Тип: {{ elementLabels[draft.elementKind] }}</p>
          <div v-if="draft.elementKind !== 'text'" class="fields">
            <label
              >Ширина
              <input
                v-model="draft.width"
                data-field="placement.width"
                type="text"
                inputmode="decimal"
            /></label>
            <label
              >Высота
              <input
                v-model="draft.height"
                data-field="placement.height"
                type="text"
                inputmode="decimal"
            /></label>
          </div>
          <label v-if="draft.elementKind === 'text'"
            >Текст надписи <textarea v-model="draft.text" data-field="placement.text" rows="3" />
          </label>
          <div v-if="draft.elementKind === 'text'" class="fields">
            <label
              >Размер шрифта
              <input
                v-model="draft.fontSize"
                data-field="placement.fontSize"
                type="text"
                inputmode="decimal"
            /></label>
            <label class="checkbox"
              ><input v-model="draft.bold" data-field="placement.bold" type="checkbox" />
              Полужирный</label
            >
          </div>
        </template>

        <FieldIssue :message="error" :field="errorField" />
        <p v-if="status" class="hint" role="status">{{ status }}</p>
        <div class="actions">
          <button v-if="compound" type="submit" class="primary" :disabled="locked || !dirty">
            {{ draft.id === null ? 'Создать объект' : 'Сохранить привязку' }}
          </button>
          <button
            v-if="recovered && !compound"
            type="button"
            :disabled="locked"
            @click="edits.finish(undefined, false)"
          >
            Применить восстановленный ввод
          </button>
          <button type="button" :disabled="locked || !dirty" @click="discard">Отменить ввод</button>
          <button
            v-if="draft.id !== null"
            type="button"
            class="danger"
            :disabled="locked || blocked"
            @click="removeSelected"
          >
            {{
              scheme.roadLayout.links.some((link) => link.placementId === draft!.id) &&
              draft.kind === 'sign-post'
                ? 'Исключить стойку'
                : 'Удалить объект'
            }}
          </button>
        </div>
      </form>
      <p v-else class="hint">Выберите объект или добавьте новый.</p>
    </div>
    <p v-if="!draft && status" class="hint" role="status">{{ status }}</p>
    <p v-if="!draft && error" class="error" role="alert">{{ error }}</p>
    <ExcludedRoadPosts
      :exclusions="scheme.roadObjectExclusions"
      :locked="Boolean(locked || blocked || !layerEditable(layers, 'signs'))"
      @restore="restoreExcluded"
    />
  </section>
</template>

<style scoped>
h2 {
  margin: 0 0 1rem;
  font-size: 1.4rem;
}
h3 {
  margin: 0 0 0.6rem;
  font-size: 1.05rem;
}
h4 {
  margin: 0 0 0.5rem;
}
.hint {
  color: var(--color-text-muted);
  font-size: 0.9rem;
  line-height: 1.5;
}
.error {
  color: var(--color-danger-text);
  font-weight: 600;
}
.actions {
  display: flex;
  gap: 0.7rem;
  flex-wrap: wrap;
  margin: 1rem 0;
}
.workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  margin-top: 1rem;
}
.object-list {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  max-height: 9rem;
  overflow: auto;
}
.object-list button {
  text-align: left;
  overflow-wrap: anywhere;
}
.object-list button[aria-pressed='true'] {
  background: var(--color-primary-surface);
  border-color: var(--color-primary);
}
.properties {
  min-width: 0;
  padding: 1rem;
  border: 1px solid var(--color-border);
  border-radius: 0.45rem;
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  gap: 0.7rem;
  margin: 0.8rem 0;
}
.fields.position-fields {
  grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
}
@media (max-width: 640px) {
  .fields.position-fields {
    grid-template-columns: 1fr 1fr;
  }
  .fields.position-fields > label:first-child {
    grid-column: 1 / -1;
  }
}
label {
  display: block;
  margin: 0.7rem 0;
  font-size: 0.9rem;
  font-weight: 600;
}
input[type='text'],
input[type='search'],
select,
textarea {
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
  align-self: end;
}
.checkbox input {
  width: auto;
}
button {
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--color-primary);
  border-radius: 0.4rem;
  background: var(--color-surface);
  color: var(--color-primary);
  cursor: pointer;
  font: inherit;
}
button.primary {
  background: var(--color-primary);
  color: var(--color-on-primary);
}
button.danger {
  border-color: var(--color-danger-text);
  color: var(--color-danger-text);
}
button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
button:not(:disabled):focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 2px;
}
.previews {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  max-height: 15rem;
  overflow: auto;
}
figure {
  width: 5rem;
  margin: 0;
  padding: 0.4rem;
  border: 1px solid var(--color-border);
  border-radius: 0.35rem;
  text-align: center;
}
figure img,
figure svg {
  display: block;
  width: 100%;
  height: 3.5rem;
  object-fit: contain;
}
figcaption {
  overflow-wrap: anywhere;
  font-size: 0.8rem;
}
.missing {
  min-height: 3.5rem;
  color: var(--color-danger-text);
  font-size: 0.75rem;
}
@media (max-width: 42rem) {
  .workspace {
    grid-template-columns: 1fr;
  }
  .object-list {
    max-height: 12rem;
  }
}
</style>
