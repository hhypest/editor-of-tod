<script setup lang="ts">
import { placementLayer, layerEditable, type SheetLayers } from '../presentation/sheet-layers'
import { removePlacements } from '../domain/edit-placements'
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
  movePlacements,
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
import { canShiftDrawingX, snapMovement, separateSheetPosts } from '../presentation/sheet-editing'
import {
  projectDraftSheet,
  drawSheet,
  objectsOutside,
  overlappingPosts,
  sheetEditorGeometry,
} from '../domain/sheet'
import { branchInstallationCaption } from '../domain/project-road-geometry'
import SheetPaper from './SheetPaper.vue'
import SheetGroupActions from './SheetGroupActions.vue'

type Placement = Scheme['placements'][number]
type Drag = {
  id: number
  pointerId: number
  free: boolean
  clientX: number
  clientY: number
  deltaX: number
  deltaY: number
}

const props = defineProps<{
  scheme: Scheme
  layers?: SheetLayers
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
function visible(p: Placement) {
  const layer = placementLayer(p)
  return !layer || props.layers?.[layer].visible !== false
}
function editable(p: Placement) {
  return layerEditable(props.layers, placementLayer(p))
}
const signsEditable = computed(() => layerEditable(props.layers, 'signs'))
const choices = computed(() => props.scheme.placements.filter(editable))
const groupIds = ref<number[] | null>(null)
watch([choices, () => props.scheme.id], ([available, id], [, previous]) => {
  if (id !== previous) {
    groupIds.value = null
    return
  }
  if (!groupIds.value) return
  const present = new Set(available.map((p) => p.id))
  const kept = groupIds.value.filter((id) => present.has(id))
  if (kept.length !== groupIds.value.length) groupIds.value = kept
})
watch(
  () => props.selectedId,
  () => {
    groupIds.value = null
  },
)
function clickPlacement(event: MouseEvent, id: number) {
  if (props.locked) return
  if (groupIds.value !== null || event.ctrlKey || event.metaKey) {
    const current =
      groupIds.value ??
      (props.selectedId !== null &&
      props.selectedId !== id &&
      choices.value.some((p) => p.id === props.selectedId)
        ? [props.selectedId]
        : [])
    groupIds.value = current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    return
  }
  selectOnSheet(id, event.detail === 0 || !movedByPointer)
}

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
} = useWorkspaceSignPalette(
  {
    get scheme() {
      return props.scheme
    },
    get selectedId() {
      return props.selectedId
    },
    get locked() {
      return props.locked || !signsEditable.value
    },
  },
  activeSigns,
  (scheme) => emit('apply', scheme),
)
const layout = computed(() => schemeLayout(props.scheme))
const { rules } = useNormativeRules()
const dimensions = computed(() => figureDimensions(props.scheme, rules.value))
const guides = ['L0', 'L1', 'Z0', 'Z1', 'E', 'AX'] as const
const options = computed(() => ({
  editorLayers: true,
  ...sheetOptions(
    signSizes.value,
    catalogSource.value,
    props.localRevision,
    props.modifiedSinceLocalSave,
  ),
}))
const baseSheet = computed(() => projectDraftSheet(props.scheme, rules.value))
const editorGeometry = computed(() => sheetEditorGeometry(baseSheet.value, options.value))
function render(scheme: Scheme) {
  return drawSheet(projectDraftSheet(scheme, rules.value), options.value)
}
const snapped = computed(() => {
  const move = drag.value
  const placement = move && props.scheme.placements.find((p) => p.id === move.id)
  if (!move || !placement) return { offset: { x: 0, y: 0 }, active: [] }
  const delta = { x: move.deltaX, y: move.deltaY }
  if (move.free) return { offset: delta, active: [] }
  return snapMovement(
    layout.value.coordinates(placement),
    delta,
    editorGeometry.value.guides,
    zoom.value,
    canShiftDrawingX(props.scheme, placement),
  )
})
const displayedScheme = computed(() => {
  const move = drag.value
  if (!move || (!move.deltaX && !move.deltaY)) return props.scheme
  try {
    return movePlacement(props.scheme, move.id, snapped.value.offset.x, snapped.value.offset.y)
  } catch {
    return props.scheme
  }
})
const drawing = computed(() =>
  displayedScheme.value === props.scheme
    ? editorGeometry.value.drawing
    : render(displayedScheme.value),
)
const paperDrawing = computed(() => {
  const source = drawing.value
  const byId = new Map(props.scheme.placements.map((p) => [p.id, p]))
  const nodes = source.nodes.filter((node) => {
    if (node.editorLayer && props.layers?.[node.editorLayer].visible === false) return false
    const placement =
      node.t === 'group' && node.objectId !== undefined ? byId.get(node.objectId) : undefined
    return !placement || visible(placement)
  })
  return { ...source, nodes }
})
const pairs = computed(() => overlappingPosts(drawing.value))
const overlappingIds = computed(() => new Set(pairs.value.flat()))
const outsideIds = computed(() => new Set(objectsOutside(drawing.value)))
const actionMessage = ref('')
watch(
  () => props.scheme,
  () => {
    actionMessage.value = ''
  },
  { flush: 'sync' },
)
async function separatePosts() {
  if (props.locked || !signsEditable.value || drag.value || !pairs.value.length) return
  const next = separateSheetPosts(
    props.scheme,
    editorGeometry.value.drawing,
    editorGeometry.value.obstacles,
    render,
  )
  if (next !== props.scheme) emit('apply', next)
  await nextTick()
  actionMessage.value = pairs.value.length
    ? 'Для оставшихся стоек требуется ручное размещение.'
    : 'Стойки разведены. Перемещения можно отменить одним действием.'
}
const targets = computed(() => {
  const placements = new Map(props.scheme.placements.map((p) => [p.id, p]))
  return drawing.value.objectBoxes.flatMap(({ id, box }) => {
    const placement = placements.get(id)
    return placement && visible(placement) ? [{ placement, box }] : []
  })
})

watch(
  () => [props.scheme, props.locked, zoom.value, choices.value],
  () => {
    drag.value = null
  },
)
function beginDrag(event: PointerEvent, placement: Placement): void {
  if (
    props.locked ||
    !editable(placement) ||
    event.button !== 0 ||
    drag.value ||
    groupIds.value !== null ||
    event.ctrlKey ||
    event.metaKey
  )
    return
  selectOnSheet(placement.id)
  error.value = ''
  movedByPointer = false
  drag.value = {
    id: placement.id,
    pointerId: event.pointerId,
    free: event.altKey,
    clientX: event.clientX,
    clientY: event.clientY,
    deltaX: 0,
    deltaY: 0,
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function updateDrag(event: PointerEvent): void {
  if (!drag.value || drag.value.pointerId !== event.pointerId) return
  drag.value.free = event.altKey
  drag.value.deltaX = Math.round((event.clientX - drag.value.clientX) / zoom.value)
  drag.value.deltaY = Math.round((event.clientY - drag.value.clientY) / zoom.value)
}

function finishDrag(event: PointerEvent): void {
  if (!drag.value || drag.value.pointerId !== event.pointerId) return
  if (event.type === 'pointerup') updateDrag(event)
  const { id, deltaX, deltaY } = drag.value
  movedByPointer = Boolean(deltaX || deltaY)
  const { x, y } = snapped.value.offset
  drag.value = null
  if (props.locked || event.type !== 'pointerup' || (!deltaX && !deltaY)) return
  if (x || y) applyMovement(id, x, y)
}

function applyMovement(id: number, deltaX: number, deltaY: number): void {
  try {
    emit('apply', movePlacement(props.scheme, id, deltaX, deltaY))
    error.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось переместить объект.'
  }
}

function moveWithKeys(selected: Placement[], dx: number, dy: number, largeStep: boolean) {
  let scheme = props.scheme
  const moves = []
  for (const p of selected) {
    if (dx && p.kind === 'sign-post' && p.distance && !layout.value.branch(p.id)) {
      scheme = stepPostDistance(scheme, p.id, Math.sign(dx) * (largeStep ? 10 : 5))
    } else moves.push({ id: p.id, dx, dy })
  }
  return moves.length ? movePlacements(scheme, moves) : scheme
}

async function onKeydown(event: KeyboardEvent, placement: Placement) {
  if (
    props.locked ||
    !editable(placement) ||
    drag.value ||
    event.isComposing ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey
  )
    return
  const deleting = event.key === 'Delete'
  if (!deleting && !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
  const ids = groupIds.value ?? [placement.id]
  if (!ids.includes(placement.id)) return
  event.preventDefault()
  if (deleting && event.repeat) return
  const step = event.shiftKey ? 10 : 1
  const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
  const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
  const group = new Set(ids)
  const index = choices.value.findIndex((p) => p.id === placement.id)
  const nextFocus =
    choices.value.slice(index + 1).find((p) => !group.has(p.id)) ??
    choices.value
      .slice(0, index)
      .reverse()
      .find((p) => !group.has(p.id))
  try {
    const selected = choices.value.filter((p) => group.has(p.id))
    if (selected.length !== group.size) return
    const next = deleting
      ? removePlacements(props.scheme, ids)
      : moveWithKeys(selected, dx, dy, event.shiftKey)
    if (!groupIds.value) emit('select', placement.id)
    if (next !== props.scheme) emit('apply', next)
    error.value = ''
    if (deleting) {
      await nextTick()
      actionMessage.value =
        'С листа убрано объектов: ' + ids.length + '. Ctrl+Z возвращает их на место.'
      const button =
        nextFocus &&
        sheetViewport.value?.querySelector<HTMLButtonElement>(
          '[data-placement-id="' + nextFocus.id + '"]',
        )
      if (button && nextFocus) {
        if (!groupIds.value) selectOnSheet(nextFocus.id)
        button.focus()
      } else sheetViewport.value?.focus()
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Не удалось изменить объекты листа.'
  }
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
          в свойствах или стрелками. Delete удаляет объект в фокусе или выбранную группу. Ctrl+Z
          отменяет изменение, Ctrl+Y повторяет его.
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
    <SheetGroupActions
      v-model="groupIds"
      :choices="choices"
      :scheme="scheme"
      :locked="locked || !!drag"
      @apply="emit('apply', $event)"
    />
    <div v-show="groupIds === null" id="workspace-sign-palette" tabindex="-1">
      <SignPalette
        v-if="!catalogLoading"
        :signs="activeSigns"
        :unavailable="catalogUnavailable"
        :locked="locked || !signsEditable"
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
            :disabled="locked || !signsEditable"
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

    <div v-if="groupIds === null" class="drawing-actions">
      <button
        type="button"
        :disabled="locked || !signsEditable || !!drag || !pairs.length"
        @click="separatePosts"
      >
        Развести стойки
      </button>
      <span>Удерживайте Alt для переноса без привязки к линиям.</span>
    </div>
    <div class="sheet-editor" :class="{ grouping: groupIds !== null }">
      <div
        ref="sheetViewport"
        tabindex="-1"
        :data-outside="outsideIds.size || undefined"
        class="scroll"
        aria-label="Редактирование листа A4"
      >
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
              :drawing="paperDrawing"
              :release="false"
              :sign-url="signUrl"
              @image-error="imageFailed"
            />
            <svg
              v-if="snapped.active.length && displayedScheme !== scheme"
              class="snap-guides"
              aria-hidden="true"
              :viewBox="`0 0 ${WORKSPACE_WIDTH} ${WORKSPACE_HEIGHT}`"
            >
              <line
                v-for="line in snapped.active"
                :key="line.axis"
                :data-snap-guide="line.label"
                :x1="line.axis === 'x' ? line.value : line.start"
                :x2="line.axis === 'x' ? line.value : line.end"
                :y1="line.axis === 'y' ? line.value : line.start"
                :y2="line.axis === 'y' ? line.value : line.end"
              />
            </svg>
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
              :data-sheet-conflict="
                overlappingIds.has(placement.id) || outsideIds.has(placement.id) || undefined
              "
              :aria-label="nameFor(placement)"
              :data-branch-post="layout.branch(placement.id)?.nodeId"
              :aria-pressed="
                groupIds === null ? selectedId === placement.id : groupIds.includes(placement.id)
              "
              :data-sign-drop-target="hovered === placement.id || undefined"
              @dragover="over($event, placement)"
              @dragleave="hovered === placement.id && (hovered = null)"
              @drop="drop($event, placement)"
              :disabled="locked || !editable(placement)"
              :title="
                placement.kind === 'sign-post' &&
                (placement.distance || layout.branch(placement.id))
                  ? `${nameFor(placement)} · ${distanceCaption(placement)}`
                  : `${nameFor(placement)} · ${placement.position.anchor}`
              "
              @click="clickPlacement($event, placement.id)"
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
      <aside
        v-show="groupIds === null"
        ref="inspector"
        class="inspector"
        aria-label="Свойства и действия с объектами"
      >
        <slot />
      </aside>
    </div>
    <div class="drawing-feedback" aria-live="polite">
      <span v-if="pairs.length" data-sheet-overlaps
        >Перекрываются стойки № {{ [...overlappingIds].join(', ') }}.</span
      >
      <span v-if="outsideIds.size" data-sheet-outside
        >За границей листа объекты № {{ [...outsideIds].join(', ') }}.</span
      >
      <span>{{ actionMessage }}</span>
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
.sheet-editor.grouping {
  grid-template-columns: minmax(0, 1fr);
}
.grouping .placement {
  cursor: pointer;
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
.drawing-actions {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  flex-wrap: wrap;
  margin-bottom: 0.6rem;
}
.drawing-feedback {
  min-height: 2.5rem;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  color: var(--color-danger-text);
}
.snap-guides {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.snap-guides line {
  stroke: #08665c;
  stroke-width: 2;
  stroke-dasharray: 6 4;
  vector-effect: non-scaling-stroke;
}
.scroll[data-outside] {
  box-shadow:
    inset 0 0 0 2px var(--color-danger-text),
    0 0 0 2px var(--color-danger-text);
}
.placement[data-sheet-conflict]:focus-visible {
  box-shadow: inset 0 0 0 2px #1662ba;
}
.placement[data-sheet-conflict] {
  outline: 3px dashed #aa2031;
  outline-offset: 1px;
  background: rgba(200, 24, 42, 0.14);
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
