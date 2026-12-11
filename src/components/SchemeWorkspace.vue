<script setup lang="ts">
import TermHint from './TermHint.vue'
import HelpLink from './HelpLink.vue'
import SignPalette from './SignPalette.vue'
import { useWorkspaceSignPalette } from '../composables/useWorkspaceSignPalette'
import { useSheetCatalog } from '../composables/useSheetCatalog'
import { sheetOptions } from '../presentation/sheet-options'
import { elementLabels } from '../domain/placement-labels'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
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
import { projectDraftSheet, drawSheet, objectsOutside } from '../domain/sheet'
import { branchInstallationCaption } from '../domain/project-road-geometry'
import SheetPaper from './SheetPaper.vue'

type Placement = Scheme['placements'][number]
type Drag = {
  id: number
  pointerId: number
  clientX: number
  clientY: number
  deltaX: number
  deltaY: number
}

const props = defineProps<{
  scheme: Scheme
  selectedId: number | null
  locked: boolean
  localRevision: number | null
  modifiedSinceLocalSave: boolean
}>()
const emit = defineEmits<{
  apply: [scheme: Scheme]
  select: [id: number]
  selectRoadNode: [id: number]
}>()
const inspector = ref<HTMLElement | null>(null)
function showProperties(selector: string, reveal = false) {
  const panel = inspector.value
  const target = panel?.querySelector<HTMLElement>(selector)
  if (!panel || !target) return
  if (reveal && matchMedia('(max-width: 850px)').matches) {
    target.scrollIntoView({ block: 'nearest' })
    return
  }
  // Keep the pointer over the drawing during drag.
  if (getComputedStyle(panel).overflowY === 'auto' && panel.scrollHeight > panel.clientHeight)
    panel.scrollTop += target.getBoundingClientRect().top - panel.getBoundingClientRect().top
}
function selectOnSheet(id: number, reveal = false) {
  emit('select', id)
  void nextTick(() => showProperties('.properties', reveal))
}
function selectRoadNode(id: number) {
  if (props.locked) return
  emit('selectRoadNode', id)
  void nextTick(() => showProperties('[data-road-node-editor]', true))
}
function selectDrawingNode(event: MouseEvent) {
  const node = event.target instanceof Element ? event.target.closest('[data-road-node-id]') : null
  if (node) selectRoadNode(Number(node.getAttribute('data-road-node-id')))
}
const sheetViewport = ref<HTMLElement | null>(null)
const fitZoom = ref(0.5)
const zoomChoice = ref<number | 'fit'>('fit')
const zoom = computed(() => (zoomChoice.value === 'fit' ? fitZoom.value : zoomChoice.value))
let viewportObserver: ResizeObserver | undefined
let resizeFrame = 0
onMounted(() => {
  viewportObserver = new ResizeObserver(([entry]) => {
    cancelAnimationFrame(resizeFrame)
    if (entry && entry.contentRect.width > 0)
      resizeFrame = requestAnimationFrame(() => {
        fitZoom.value = Math.min(1, entry.contentRect.width / WORKSPACE_WIDTH)
      })
  })
  if (sheetViewport.value) viewportObserver.observe(sheetViewport.value)
})
onUnmounted(() => {
  viewportObserver?.disconnect()
  cancelAnimationFrame(resizeFrame)
})
const drag = ref<Drag | null>(null)
let movedByPointer = false
const error = ref('')
const { activeSigns, signSizes, catalogState, catalogSource, signUrl, imageFailed } =
  useSheetCatalog(() => props.scheme)
const catalogUnavailable = computed(() => catalogState.value === 'unavailable')
const catalogLoading = computed(() => catalogState.value === 'loading')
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
const { rules } = useNormativeRules()
const dimensions = computed(() => figureDimensions(props.scheme, rules.value))
const guides = ['L0', 'L1', 'Z0', 'Z1', 'E', 'AX'] as const
const displayedScheme = computed(() => {
  const move = drag.value
  if (!move || (!move.deltaX && !move.deltaY)) return props.scheme
  try {
    return movePlacement(props.scheme, move.id, move.deltaX, move.deltaY)
  } catch {
    return props.scheme
  }
})
const drawing = computed(() =>
  drawSheet(
    projectDraftSheet(displayedScheme.value, rules.value),
    sheetOptions(
      signSizes.value,
      catalogSource.value,
      props.localRevision,
      props.modifiedSinceLocalSave,
    ),
  ),
)
const targets = computed(() => {
  const placements = new Map(props.scheme.placements.map((p) => [p.id, p]))
  return drawing.value.objectBoxes.flatMap(({ id, box }) => {
    const placement = placements.get(id)
    return placement ? [{ placement, box }] : []
  })
})
const outsideCount = computed(() => objectsOutside(drawing.value).length)
watch(
  () => [props.scheme, props.locked, zoom.value],
  () => {
    drag.value = null
  },
)
function beginDrag(event: PointerEvent, placement: Placement): void {
  if (props.locked || event.button !== 0 || drag.value) return
  selectOnSheet(placement.id)
  error.value = ''
  movedByPointer = false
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
  if (event.type === 'pointerup') updateDrag(event)
  const { id, deltaX, deltaY } = drag.value
  movedByPointer = Boolean(deltaX || deltaY)
  drag.value = null
  if (props.locked || event.type !== 'pointerup' || (!deltaX && !deltaY)) return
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
          Выберите объект на листе A4, чтобы открыть его свойства рядом с рисунком. Перетащите
          объект или нажмите стрелку (Shift + стрелка — 10 единиц). У стойки подписано расстояние до
          начала работ: перенос влево или вправо меняет его, а стрелки сдвигают на 5 м (с Shift — на
          10 м). Изменение попадёт в историю и сохранится после сохранения проекта. В полном плане
          примыканий перетаскивание упакованных стоек меняет только условный рисунок; метры задаются
          в свойствах или стрелками.
        </p>
      </div>
      <label for="workspace-zoom">
        Масштаб просмотра
        <select id="workspace-zoom" v-model="zoomChoice">
          <option value="fit">По ширине листа</option>
          <option :value="0.35">35%</option>
          <option :value="0.5">50%</option>
          <option :value="0.75">75%</option>
          <option :value="1">100%</option>
        </select>
      </label>
    </div>
    <slot name="setup" />
    <p class="notice">
      Размеры этапа 2 для рисунка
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
    <div class="guide" aria-label="Опорные точки рисунка">
      <TermHint v-for="name in guides" :key="name" :term="name">{{ name }}</TermHint>
    </div>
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
    <div v-if="drawing.roadProblems?.length" class="notice" data-road-problems>
      <p>Замечания к рисунку примыканий:</p>
      <ul>
        <li v-for="(problem, index) in drawing.roadProblems" :key="index">
          {{ problem.message }}
          <button
            v-for="id in problem.nodeIds"
            :key="id"
            type="button"
            :disabled="locked"
            @click="selectRoadNode(id)"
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

    <div class="sheet-editor">
      <div ref="sheetViewport" class="scroll" aria-label="Редактирование листа A4">
        <div
          class="viewport"
          :style="{ width: `${WORKSPACE_WIDTH * zoom}px`, height: `${WORKSPACE_HEIGHT * zoom}px` }"
        >
          <div
            class="sheet"
            :style="{
              width: WORKSPACE_WIDTH + 'px',
              height: WORKSPACE_HEIGHT + 'px',
              transform: `scale(${zoom})`,
            }"
          >
            <SheetPaper
              @click="selectDrawingNode"
              :drawing="drawing"
              :release="false"
              :sign-url="signUrl"
              @image-error="imageFailed"
            />
            <button
              v-for="{ placement, box } in targets"
              :key="placement.id"
              type="button"
              class="placement"
              :style="{
                left: box[0] + 'px',
                top: box[1] + 'px',
                width: Math.max(1, box[2]) + 'px',
                height: Math.max(1, box[3]) + 'px',
              }"
              :data-placement-id="placement.id"
              :aria-label="nameFor(placement)"
              :data-branch-post="layout.branch(placement.id)?.nodeId"
              :aria-pressed="selectedId === placement.id"
              :data-sign-drop-target="hovered === placement.id || undefined"
              @dragover="over($event, placement)"
              @dragleave="hovered === placement.id && (hovered = null)"
              @drop="drop($event, placement)"
              :disabled="locked"
              :title="
                placement.kind === 'sign-post' &&
                (placement.distance || layout.branch(placement.id))
                  ? `${nameFor(placement)} · ${distanceCaption(placement)}`
                  : `${nameFor(placement)} · ${placement.position.anchor}`
              "
              @click="selectOnSheet(placement.id, $event.detail === 0 || !movedByPointer)"
              @pointerdown="beginDrag($event, placement)"
              @pointermove="updateDrag"
              @pointerup="finishDrag"
              @pointercancel="finishDrag"
              @lostpointercapture="finishDrag"
              @keydown="onKeydown($event, placement)"
            >
              <span
                v-if="distanceCaption(placement)"
                class="distance-tip"
                :class="{ moving: drag?.id === placement.id && drag.deltaX !== 0 }"
                data-post-distance
                >{{ distanceCaption(placement) }}</span
              >
            </button>
          </div>
        </div>
      </div>
      <aside ref="inspector" class="inspector" aria-label="Свойства и действия с объектами">
        <slot />
      </aside>
    </div>
    <slot name="proposals" />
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

.guide {
  display: flex;
  gap: 0.6rem;
  flex-wrap: wrap;
}
.sheet-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(17rem, 24vw, 22rem);
  gap: 1rem;
  align-items: start;
}
.scroll,
.inspector {
  min-width: 0;
  max-height: 75vh;
  overflow: auto;
  border: 1px solid var(--color-border);
  border-radius: 0.4rem;
}
.inspector {
  padding: 0.8rem;
  background: var(--color-surface);
}
.scroll {
  background: var(--color-surface-muted);
}
.viewport {
  position: relative;
  overflow: clip;
}
.sheet {
  position: absolute;
  inset: 0 auto auto 0;
  transform-origin: top left;
  background: white;
  color: black;
  color-scheme: light;
}
.sheet-paper {
  display: block;
  width: 100%;
  height: 100%;
}
.sheet-paper :deep(text) {
  white-space: pre;
}
.sheet-paper :deep([data-drawn-sign] text) {
  text-rendering: geometricPrecision;
}
.placement {
  position: absolute;
  appearance: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  touch-action: none;
  cursor: grab;
}
.placement[aria-pressed='true'],
.placement:focus-visible,
.placement[data-sign-drop-target] {
  outline: 3px solid #1662ba;
  outline-offset: 2px;
  z-index: 1;
}
.placement:active {
  cursor: grabbing;
}
.distance-tip:not(.moving) {
  position: absolute;
  clip-path: inset(50%);
  width: 1px;
  height: 1px;
  overflow: hidden;
}
.distance-tip.moving {
  position: absolute;
  bottom: 100%;
  left: 0;
  white-space: nowrap;
  background: white;
  color: black;
}
@media (max-width: 850px) {
  .sheet-editor {
    grid-template-columns: minmax(0, 1fr);
  }
  .inspector {
    max-height: none;
  }
  .scroll {
    max-height: 60vh;
  }
}
</style>
