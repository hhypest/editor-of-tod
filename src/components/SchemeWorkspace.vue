<script setup lang="ts">
import TermHint from './TermHint.vue'
import HelpLink from './HelpLink.vue'
import { roadDrawingNodes } from '../domain/road-automation-state'
import SignPalette from './SignPalette.vue'
import { useWorkspaceSignPalette } from '../composables/useWorkspaceSignPalette'
import { listSigns, type SignSummary } from '../services/local-signs'
import { elementLabels } from '../domain/placement-labels'
import { computed, ref, watch } from 'vue'
import {
  movePlacement,
  schemeLayout,
  stepPostDistance,
  WORKSPACE_HEIGHT,
  WORKSPACE_WIDTH,
} from '../domain/placement-workspace'
import { postCaption, postMetres, snapPostMetres } from '../domain/post-distance'
import { decimalComma } from '../domain/number-format'
import type { Scheme } from '../domain/model'
import { figureDimensions } from '../domain/figure-dimensions'
import { templateLabel } from '../domain/registry'
import { useNormativeRules } from '../composables/useNormativeRules'
import { projectRoadSheet, drawRoadSheet } from '../domain/road-sheet'
import { branchInstallationCaption } from '../domain/branch-post-geometry'
import SheetNodes from './SheetNodes.vue'
import RoadworkSymbol from './RoadworkSymbol.vue'
import SignPreview from './SignPreview.vue'

type Placement = Scheme['placements'][number]
type Drag = {
  id: number
  pointerId: number
  clientX: number
  clientY: number
  deltaX: number
  deltaY: number
}

const props = defineProps<{ scheme: Scheme; selectedId: number | null; locked: boolean }>()
const emit = defineEmits<{
  apply: [scheme: Scheme]
  select: [id: number]
  selectRoadNode: [id: number]
}>()
const zoom = ref(0.5)
const drag = ref<Drag | null>(null)
const error = ref('')
const catalogUnavailable = ref(false)
const activeSigns = ref<SignSummary[]>([])
const catalogLoading = ref(true)
const catalog = computed(
  () =>
    new Set([
      ...activeSigns.value.map((sign) => sign.code),
      ...Object.keys(props.scheme.signImages.revisions),
    ]),
)
const {
  posts,
  target,
  hovered,
  notice: paletteNotice,
  setDrag,
  add,
  over,
  drop,
} = useWorkspaceSignPalette(props, activeSigns, (scheme) => emit('apply', scheme))
const layout = computed(() => schemeLayout(props.scheme))
const roadDrawing = computed(() =>
  drawRoadSheet(
    projectRoadSheet(roadDrawingNodes(props.scheme), layout.value.anchors, layout.value.scale),
  ),
)
const anchors = computed(() => layout.value.anchors)
const { rules } = useNormativeRules()
const dimensions = computed(() => figureDimensions(props.scheme, rules.value))
const guides = computed(() =>
  (['L0', 'L1', 'Z0', 'Z1', 'E', 'AX'] as const).map((name) => ({
    name,
    x: anchors.value[name],
  })),
)
const outsideCount = computed(
  () =>
    props.scheme.placements.filter((placement) => {
      const { x, y } = layout.value.coordinates(placement)
      return x < 0 || x > WORKSPACE_WIDTH || y < 0 || y > WORKSPACE_HEIGHT
    }).length,
)

let catalogRequest = 0
watch(
  () => props.scheme.id,
  async () => {
    const request = ++catalogRequest
    activeSigns.value = []
    catalogLoading.value = true
    catalogUnavailable.value = false
    try {
      const signs = await listSigns()
      if (request !== catalogRequest) return
      activeSigns.value = signs
    } catch {
      if (request === catalogRequest) catalogUnavailable.value = true
    } finally {
      if (request === catalogRequest) catalogLoading.value = false
    }
  },
  { immediate: true },
)

function left(placement: Placement): number {
  return (
    layout.value.coordinates(placement).x +
    (drag.value?.id === placement.id ? drag.value.deltaX : 0)
  )
}

function top(placement: Placement): number {
  const baselineAdjustment =
    placement.kind === 'element' && placement.elementKind === 'text'
      ? (placement.fontSizeSvg ?? 14)
      : 0
  return (
    layout.value.coordinates(placement).y -
    baselineAdjustment +
    (drag.value?.id === placement.id ? drag.value.deltaY : 0)
  )
}

function beginDrag(event: PointerEvent, placement: Placement): void {
  if (props.locked || event.button !== 0) return
  emit('select', placement.id)
  error.value = ''
  drag.value = {
    id: placement.id,
    pointerId: event.pointerId,
    clientX: event.clientX,
    clientY: event.clientY,
    deltaX: 0,
    deltaY: 0,
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function updateDrag(event: PointerEvent): void {
  if (!drag.value || drag.value.pointerId !== event.pointerId) return
  drag.value.deltaX = Math.round((event.clientX - drag.value.clientX) / zoom.value)
  drag.value.deltaY = Math.round((event.clientY - drag.value.clientY) / zoom.value)
}

function finishDrag(event: PointerEvent): void {
  if (!drag.value || drag.value.pointerId !== event.pointerId) return
  const { id, deltaX, deltaY } = drag.value
  drag.value = null
  if (event.type === 'pointercancel' || (!deltaX && !deltaY)) return
  applyMovement(id, deltaX, deltaY)
}

function applyMovement(id: number, deltaX: number, deltaY: number): void {
  try {
    emit('apply', movePlacement(props.scheme, id, deltaX, deltaY))
    error.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось переместить объект.'
  }
}

function onKeydown(event: KeyboardEvent, placement: Placement): void {
  if (props.locked || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key))
    return
  event.preventDefault()
  const step = event.shiftKey ? 10 : 1
  const deltaX = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
  const deltaY = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
  emit('select', placement.id)
  // У стойки с расстоянием стрелки влево и вправо меняют расстояние: 5 м, с Shift — 10 м.
  if (
    placement.kind === 'sign-post' &&
    placement.distance &&
    !layout.value.branch(placement.id) &&
    deltaX !== 0
  ) {
    try {
      emit(
        'apply',
        stepPostDistance(props.scheme, placement.id, Math.sign(deltaX) * (event.shiftKey ? 10 : 5)),
      )
      error.value = ''
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Не удалось переместить объект.'
    }
    return
  }
  applyMovement(placement.id, deltaX, deltaY)
}

/**
 * Подпись расстояния у стойки. Во время перетаскивания показывает расстояние, которое стойка
 * получит, если её отпустить: «≈ 180 м».
 */
function distanceCaption(placement: Placement): string {
  if (placement.kind !== 'sign-post') return ''
  const branch = layout.value.branch(placement.id)
  if (branch) return branchInstallationCaption(branch.link) ?? 'установка не задана'
  const distances = props.scheme.parameters.signDistancesMetres
  if (!placement.distance) return placement.distanceLabel ? 'без расстояния' : ''
  const packed = props.scheme.roadLayout.automation?.layoutPositions?.some(
    (item) => item.placementId === placement.id,
  )
  const moving = !packed && drag.value?.id === placement.id ? drag.value.deltaX : 0
  if (!moving) {
    const metres = postMetres(placement.distance, distances)
    return metres === null ? 'расстояние не заполнено' : postCaption(placement.distance, distances)
  }
  const { scale, coordinates } = layout.value
  const { approach } = placement.distance
  const metres = snapPostMetres(
    scale.metres(approach, coordinates(placement).x + moving),
    scale.stops(approach),
  )
  return `≈ ${decimalComma(metres)} м`
}

function nameFor(placement: Placement): string {
  if (placement.kind === 'sign-post')
    return `Стойка № ${placement.id}: ${placement.signIds.join(', ')}`
  return `${elementLabels[placement.elementKind]} № ${placement.id}${placement.text ? `: ${placement.text}` : ''}`
}
</script>

<template>
  <section aria-labelledby="workspace-title">
    <div class="heading">
      <div>
        <HelpLink section="stage-objects" />
        <h2 id="workspace-title">Рабочая область объектов</h2>
        <p class="hint">
          Перетащите объект или выделите его и нажмите стрелку (Shift + стрелка — 10 единиц). У
          стойки подписано расстояние до начала работ: перенос влево или вправо меняет его, а
          стрелки сдвигают на 5 м (с Shift — на 10 м). Изменение попадёт в историю и сохранится
          после сохранения проекта. В полном плане примыканий перетаскивание упакованных стоек
          меняет только условный рисунок; метры задаются в свойствах или стрелками.
        </p>
      </div>
      <label for="workspace-zoom">
        Масштаб просмотра
        <select id="workspace-zoom" v-model.number="zoom">
          <option :value="0.35">35%</option>
          <option :value="0.5">50%</option>
          <option :value="0.75">75%</option>
          <option :value="1">100%</option>
        </select>
      </label>
    </div>
    <p class="notice">
      Цветные участки показывают введённую размерную цепочку рисунка
      {{ templateLabel(scheme.template.code) }}: отвод, участок перед фронтом, фронт работ{{
        scheme.template.code === 'b33' ? ' и выходной отвод' : ''
      }}. Масштаб условный; расстановка знаков и применимость схемы требуют предметной сверки.
    </p>
    <ol class="dimension-summary" aria-label="Сравнение размеров с рисунком ОДМ">
      <li v-for="part in dimensions" :key="part.part" :class="{ differs: !part.agreesWithFigure }">
        {{ part.title }}: {{ part.enteredMetres }} м ({{
          part.basis ?? `рисунок: ${part.figureLabel}`
        }}){{ part.agreesWithFigure ? '' : ' — сверить' }}
      </li>
    </ol>
    <p v-if="scheme.roadLayout.links.some((link) => link.branchPlacement)" class="hint">
      Стойки на ветвях перемещаются в условных единицах листа. Замер установки в метрах
      редактируется отдельно и при переносе сохраняется.
    </p>
    <p v-if="locked" class="hint" role="status">
      Сначала примените или отмените изменения в форме. Перемещение временно заблокировано.
    </p>
    <p v-if="catalogUnavailable" class="hint" role="status">
      Локальный каталог знаков недоступен; на местах изображений показаны коды.
    </p>
    <p v-if="outsideCount" class="hint" role="status">
      За пределами области: {{ outsideCount }}. Координаты сохранены; объект доступен в списке и
      форме свойств.
    </p>
    <div v-if="roadDrawing.problems.length" class="notice" data-road-problems>
      <p>Замечания к рисунку примыканий:</p>
      <ul>
        <li v-for="(problem, index) in roadDrawing.problems" :key="index">
          {{ problem.message }}
          <button
            v-for="id in problem.nodeIds"
            :key="id"
            type="button"
            :disabled="locked"
            @click="emit('selectRoadNode', id)"
          >
            Изменить узел №{{ id }}
          </button>
        </li>
      </ul>
    </div>
    <div id="workspace-sign-palette" tabindex="-1">
      <SignPalette
        v-if="!catalogLoading"
        :signs="activeSigns"
        :unavailable="catalogUnavailable"
        :locked="locked"
        draggable
        @choose="add"
        @drag="setDrag"
      >
        <p v-if="activeSigns.length" class="hint">
          Перетащите знак на стойку на поле или выберите стойку из списка и нажмите на знак.
        </p>
        <label v-if="posts.length"
          >Стойка для добавления знака
          <select
            :value="target?.id ?? ''"
            :disabled="locked"
            @change="emit('select', Number(($event.target as HTMLSelectElement).value))"
          >
            <option value="" disabled>Выберите стойку</option>
            <option v-for="post in posts" :key="post.id" :value="post.id">
              {{ nameFor(post) }}
            </option>
          </select></label
        >
        <p v-else class="hint">
          Добавьте стойку в свойствах объектов или соберите черновую расстановку.
        </p>
      </SignPalette>
      <p v-if="paletteNotice" role="status">{{ paletteNotice }}</p>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <div class="scroll" aria-label="Прокручиваемая координатная область">
      <div
        class="viewport"
        :style="{ width: `${WORKSPACE_WIDTH * zoom}px`, height: `${WORKSPACE_HEIGHT * zoom}px` }"
      >
        <div
          class="sheet"
          :style="{
            width: `${WORKSPACE_WIDTH}px`,
            height: `${WORKSPACE_HEIGHT}px`,
            transform: `scale(${zoom})`,
          }"
        >
          <svg
            v-if="scheme.roadLayout.nodes.length"
            class="road-drawing"
            :viewBox="`0 0 ${WORKSPACE_WIDTH} ${WORKSPACE_HEIGHT}`"
            aria-label="Условный рисунок примыканий"
          >
            <SheetNodes
              :nodes="roadDrawing.nodes"
              :sign-url="() => null"
              prefix="workspace-roads"
            />
          </svg>
          <div class="axis" aria-hidden="true"><span>Y = 466</span></div>
          <div
            v-for="part in dimensions"
            :key="part.part"
            class="dimension-segment"
            :class="`segment-${part.part}`"
            :style="{ left: `${part.startX}px`, width: `${part.endX - part.startX}px` }"
            aria-hidden="true"
          />
          <div
            v-for="guide in guides"
            :key="guide.name"
            class="guide"
            :style="{ left: `${guide.x}px` }"
          >
            <TermHint :term="guide.name">{{ guide.name }}</TermHint>
          </div>

          <button
            v-for="placement in scheme.placements"
            :key="placement.id"
            type="button"
            class="placement"
            :class="[
              placement.kind === 'sign-post' ? 'post' : 'element',
              placement.kind === 'sign-post' && placement.stand === 'right' ? 'stand-right' : '',
              placement.kind === 'element' && placement.elementKind === 'text' ? 'text-item' : '',
            ]"
            :style="{
              left: `${left(placement)}px`,
              top: `${top(placement)}px`,
              ...(placement.kind === 'sign-post' && layout.branch(placement.id)
                ? {
                    transform: `${placement.stand === 'right' ? 'translate(-100%, -50%)' : 'translateY(-50%)'} rotate(${layout.branch(placement.id)!.rotation}deg) scale(${layout.branch(placement.id)!.link.branchPlacement?.scale ?? 1})`,
                    transformOrigin: placement.stand === 'right' ? '100% 50%' : '0 50%',
                  }
                : {}),
              ...(placement.kind === 'sign-post' &&
              !layout.branch(placement.id) &&
              layout.drawingScale(placement.id) !== 1
                ? {
                    transform: `${placement.stand === 'right' ? 'translate(-100%, -50%)' : 'translateY(-50%)'} scale(${layout.drawingScale(placement.id)})`,
                    transformOrigin: placement.stand === 'right' ? '100% 50%' : '0 50%',
                  }
                : {}),
              ...(placement.kind === 'element' && placement.elementKind !== 'text'
                ? {
                    minWidth: `${Math.max(placement.sizeSvg.width, 28)}px`,
                    minHeight: `${Math.max(placement.sizeSvg.height, 28)}px`,
                  }
                : {}),
            }"
            :aria-label="nameFor(placement)"
            :data-branch-post="layout.branch(placement.id)?.nodeId"
            :aria-pressed="selectedId === placement.id"
            :data-sign-drop-target="hovered === placement.id || undefined"
            @dragover="over($event, placement)"
            @dragleave="hovered === placement.id && (hovered = null)"
            @drop="drop($event, placement)"
            :disabled="locked"
            :title="
              placement.kind === 'sign-post' && (placement.distance || layout.branch(placement.id))
                ? `${nameFor(placement)} · ${distanceCaption(placement)}`
                : `${nameFor(placement)} · ${placement.position.anchor}`
            "
            @click="emit('select', placement.id)"
            @pointerdown="beginDrag($event, placement)"
            @pointermove="updateDrag"
            @pointerup="finishDrag"
            @pointercancel="finishDrag"
            @keydown="onKeydown($event, placement)"
          >
            <template v-if="placement.kind === 'sign-post'">
              <span v-if="placement.stand === 'left'" class="pin" aria-hidden="true" />
              <span v-for="(code, index) in placement.signIds" :key="index" class="sign">
                <SignPreview
                  :code="code"
                  :known="catalog"
                  :revisions="scheme.signImages.revisions"
                  :height="38"
                />
              </span>
              <span v-if="placement.stand === 'right'" class="pin" aria-hidden="true" />
              <small class="object-id">№ {{ placement.id }}</small>
              <small
                v-if="distanceCaption(placement)"
                class="post-distance"
                :class="{ moving: drag?.id === placement.id && drag.deltaX !== 0 }"
                data-post-distance
              >
                {{ distanceCaption(placement) }}
              </small>
            </template>
            <template v-else-if="placement.elementKind === 'text'">
              <span
                :style="{
                  fontSize: `${placement.fontSizeSvg ?? 14}px`,
                  fontWeight: placement.bold ? 700 : 400,
                }"
              >
                {{ placement.text }}
              </span>
              <small class="object-id">№ {{ placement.id }}</small>
            </template>
            <template v-else>
              <RoadworkSymbol
                :kind="placement.elementKind"
                :width="placement.sizeSvg.width"
                :height="placement.sizeSvg.height"
                :known-signs="catalog"
                :revisions="scheme.signImages.revisions"
              />
              <small class="object-id">№ {{ placement.id }}</small>
            </template>
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.heading {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 1.25rem;
  flex-wrap: wrap;
}
h2 {
  margin: 0 0 0.5rem;
  font-size: 1.4rem;
}
.hint {
  color: var(--color-text-muted);
  font-size: 0.9rem;
  line-height: 1.5;
}
.heading .hint {
  max-width: 45rem;
  margin: 0;
}
label {
  color: var(--color-text);
  font-size: 0.9rem;
  font-weight: 600;
}
select {
  max-width: 100%;
  display: block;
  margin-top: 0.3rem;
  padding: 0.4rem;
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  background: var(--color-surface);
  font: inherit;
}
.notice {
  margin: 1rem 0;
  padding: 0.8rem 1rem;
  border-left: 4px solid var(--color-warning-text);
  background: var(--color-warning-surface);
  line-height: 1.5;
}
.dimension-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem 1.5rem;
  margin: 0 0 1rem;
  padding-left: 1.5rem;
  font-size: 0.9rem;
}
.dimension-summary .differs {
  color: var(--color-danger-text);
  font-weight: 600;
}
.error {
  color: var(--color-danger-text);
  font-weight: 600;
}
.scroll {
  width: 100%;
  max-height: 43rem;
  overflow: auto;
  border: 1px solid var(--color-border);
  border-radius: 0.4rem;
  background: var(--color-surface-muted);
}
.viewport {
  position: relative;
}
.sheet {
  color-scheme: light;
  color: #192534;
  position: absolute;
  inset: 0 auto auto 0;
  transform-origin: top left;
  background-color: #fff;
  background-image:
    linear-gradient(#e9eef4 1px, transparent 1px),
    linear-gradient(90deg, #e9eef4 1px, transparent 1px);
  background-size: 50px 50px;
}
.road-drawing {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.axis {
  position: absolute;
  top: 466px;
  left: 0;
  width: 100%;
  border-top: 2px solid #9baec1;
  color: #53677a;
}
.axis span {
  margin-left: 10px;
  padding: 0.15rem;
  background: #fff;
  font-size: 13px;
}
.dimension-segment {
  position: absolute;
  top: 470px;
  height: 38px;
  box-sizing: border-box;
  border: 2px solid #9b6b23;
  background: repeating-linear-gradient(45deg, #f4bb6a88 0 10px, #fff7e988 10px 20px);
  pointer-events: none;
}
.segment-buffer {
  border-color: #427e9e;
  background: #9ecbd088;
}
.segment-front {
  border: 3px dashed #a76a04;
  background: #f59e0b66;
}
.guide {
  position: absolute;
  top: 0;
  height: 100%;
  border-left: 2px dashed #b1c9df;
  color: #356187;
}
.guide :deep(.term-hint) {
  position: absolute;
  top: 9px;
  left: 3px;
  padding: 2px;
  background: #fff;
  font-size: 13px;
  font-weight: 700;
}
.placement {
  position: absolute;
  z-index: 1;
  box-sizing: border-box;
  border: 2px solid #5b7895;
  border-radius: 4px;
  background: #fff;
  color: #192534;
  cursor: grab;
  font: inherit;
  touch-action: none;
  user-select: none;
}
.placement:active {
  cursor: grabbing;
}
.placement[aria-pressed='true'] {
  z-index: 2;
  border-color: #0f5da7;
  box-shadow: 0 0 0 3px #0f5da766;
}
.placement:focus-visible {
  outline: 3px solid #0f5da7;
  outline-offset: 3px;
}
.placement:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}
.post {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 42px;
  padding: 1px;
  transform: translateY(-50%);
  white-space: nowrap;
}
.stand-right {
  transform: translate(-100%, -50%);
}
.pin {
  flex: 0 0 7px;
  height: 22px;
  border-left: 4px solid #193247;
}
.sign {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 38px;
  overflow: hidden;
  font-size: 12px;
}
.sign img {
  max-width: 80px;
  height: 38px;
  object-fit: contain;
}
.object-id {
  position: absolute;
  top: -23px;
  left: 0;
  padding: 1px 3px;
  border-radius: 3px;
  background: #dbeaf7;
  color: #183a57;
  font-size: 12px;
  font-weight: 700;
}
.post-distance {
  position: absolute;
  top: calc(100% + 2px);
  left: 0;
  padding: 1px 4px;
  border-radius: 3px;
  background: #fff3c4;
  color: #4a3b00;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.post-distance.moving {
  background: #183a57;
  color: #fff;
}
.element {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2px;
  background: #fcead4;
  font-size: 12px;
}
.text-item {
  align-items: start;
  border-style: dashed;
  background: #fffef8;
  white-space: pre-wrap;
}
[data-sign-drop-target] {
  outline: 3px dashed var(--color-focus);
  outline-offset: 3px;
}
</style>
