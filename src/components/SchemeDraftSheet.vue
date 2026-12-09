<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import {
  getSignMetadata,
  signImageUrl,
  listSigns,
  getSignCatalogSource,
} from '../services/local-signs'
import { timed } from '../services/diagnostics'
import { useNormativeRules } from '../composables/useNormativeRules'
import {
  reviewSheetRelease,
  type ReviewReport,
  type ReleaseIssue,
} from '../application/review-report'
import { templateLabel } from '../domain/registry'
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import type { Scheme } from '../domain/model'
import { projectDraftSheet } from '../domain/draft-sheet'
import {
  drawableWithoutImage,
  drawnSignBase,
  drawSheet,
  objectsOutside,
  overlappingPosts,
  SHEET_HEIGHT,
  SHEET_WIDTH,
  type SignSize,
} from '../domain/sheet-drawing'
import { downloadBlob, sheetFileName, sheetToPng } from '../services/sheet-png'
import { listDocuments } from '../services/local-documents'
import {
  catalogEditionStatus,
  documentLabel,
  type DocumentRecord,
} from '../domain/normative-documents'
import { localCalendarDate } from '../domain/pu66-review'
import SheetNodes from './SheetNodes.vue'
import ReleaseChecklist from './ReleaseChecklist.vue'
import type { ReviewLocation } from '../presentation/review/map-review-target'

const props = defineProps<{
  scheme: Scheme
  report: ReviewReport
  reloadPu66Status: () => Promise<void>
  hasPendingInput: boolean
  localRevision: number | null
  modifiedSinceLocalSave: boolean
  previewOnly?: boolean
}>()
const emit = defineEmits<{
  inspectRoadNode: [id: number]
  inspectPlacement: [id: number]
  navigate: [location: ReviewLocation]
}>()
const { rules: normativeRules, reload: reloadRules, error: rulesError } = useNormativeRules()
const sheet = computed(() => projectDraftSheet(props.scheme, normativeRules.value))
const paper = ref<SVGSVGElement | null>(null)
const host = ref<HTMLElement | null>(null)
let printPermit: { scheme: Scheme; release: boolean } | null = null
function beforePrint(): void {
  if (props.previewOnly) return
  const permitted =
    printPermit?.scheme === props.scheme &&
    printPermit.release === release.value &&
    !outputBlockers.value.length
  printPermit = null
  // beforeprint cannot await a network check or Vue's render queue.
  // Change the print guard synchronously; native draft printing remains available.
  host.value?.classList.toggle('native-print-blocked', releaseConfirmed.value && !permitted)
}
function afterPrint(): void {
  printPermit = null
  host.value?.classList.remove('native-print-blocked')
}
onMounted(() => {
  window.addEventListener('beforeprint', beforePrint)
  window.addEventListener('afterprint', afterPrint)
})
onUnmounted(() => {
  window.removeEventListener('beforeprint', beforePrint)
  window.removeEventListener('afterprint', afterPrint)
})
const prefix = `sheet-${useId()}`
const zoom = ref<number | 'fit'>(props.previewOnly ? 0.19 : 'fit')
const signSizes = ref<Map<string, SignSize>>(new Map())
const brokenImages = ref<Set<string>>(new Set())
const catalogState = ref<'loading' | 'ready' | 'partial' | 'unavailable'>('loading')
const catalogSource = ref<{ documentCode: string; edition: string } | null>(null)
const printError = ref('')
const documents = ref<DocumentRecord[]>([])
/** Версия знаков проекта (закреплённая или текущего каталога) против действующей в библиотеке. */
const editionStatus = computed(() =>
  catalogEditionStatus(catalogSource.value, documents.value, localCalendarDate(new Date())),
)
/** Составитель подтвердил проверку листа; сбрасывается при любом изменении проекта. */
const releaseConfirmed = ref(false)
const exporting = ref(false)
watch(
  () => props.scheme,
  () => {
    releaseConfirmed.value = false
  },
)

const revisionLabel = computed(() =>
  props.localRevision === null
    ? 'Проект ещё не сохранён на этом компьютере.'
    : props.modifiedSinceLocalSave
      ? `Проект изменён после версии № ${props.localRevision}.`
      : `Версия проекта № ${props.localRevision}.`,
)
const drawingOptions = computed(() => ({
  signSizes: signSizes.value,
  catalogLabel: catalogSource.value
    ? `Знаки: PNG локального каталога · ${catalogSource.value.documentCode}, версия ${catalogSource.value.edition}.`
    : 'Знаки: версия каталога не указана.',
  revisionLabel: revisionLabel.value,
}))
/** Черновая раскладка: по ней выполняются все проверки (выпуск отличается только подписями). */
const draftDrawing = computed(() => drawSheet(sheet.value, drawingOptions.value))
const roadProblems = computed(() => draftDrawing.value.roadProblems ?? [])
/** Знаки без PNG, которые нельзя нарисовать программно: печать с ними недопустима. */
const missingSigns = computed(() =>
  draftDrawing.value.signCodes.filter(
    (code) =>
      (!signSizes.value.has(code) || brokenImages.value.has(code)) && !drawableWithoutImage(code),
  ),
)
/** Знаки, нарисованные программно вместо отсутствующего PNG. */
const drawnSigns = computed(() =>
  draftDrawing.value.signCodes.filter(
    (code) =>
      (!signSizes.value.has(code) || brokenImages.value.has(code)) && drawableWithoutImage(code),
  ),
)
/** Число нанесено поверх изображения стандарта (3.24, 8.1.1/3/4, 8.2.1). */
const drawnOverBase = computed(() =>
  drawnSigns.value.filter((code) => {
    const base = drawnSignBase(code)
    return base !== null && signUrl(base) !== null
  }),
)
/** Изображения-основы нет в каталоге: знак нарисован целиком программой. */
const drawnWithoutBase = computed(() =>
  drawnSigns.value.filter((code) => !drawnOverBase.value.includes(code)),
)
const outsideIds = computed(() => objectsOutside(draftDrawing.value))
/** Причины, по которым лист нельзя печатать или выгружать; проверяются и при Ctrl+P. */
const drawingIssues = computed(() => {
  const list: ReleaseIssue[] = []
  if (props.hasPendingInput)
    list.push({ message: 'Сначала примените или отмените изменения в форме.' })
  if (catalogState.value === 'loading') list.push({ message: 'Каталог знаков ещё загружается.' })
  else if (catalogState.value !== 'ready')
    list.push({
      message: 'Для печати нужен полный доступ к локальному каталогу PNG знаков.',
      path: 'signImages',
    })
  else if (!catalogSource.value || catalogSource.value.edition === 'не указана')
    list.push({
      message:
        'Для печати загрузите каталог знаков с указанием версии ГОСТ (из PDF в библиотеке или ZIP).',
      path: 'signImages',
    })
  if (missingSigns.value.length)
    list.push({
      message: `В локальном каталоге нет PNG: ${missingSigns.value.join(', ')}. Обновите каталог знаков или исправьте объекты.`,
      path: 'signImages',
    })
  if (outsideIds.value.length)
    list.push({
      message: `Объекты № ${outsideIds.value.join(', ')} выходят за пределы листа. Исправьте их положение.`,
      placementIds: outsideIds.value,
    })
  const overlap = overlappingPosts(draftDrawing.value)[0]
  if (overlap)
    list.push({
      message: `Стойки № ${overlap[0]} и № ${overlap[1]} перекрываются. Разведите их.`,
      placementIds: overlap,
    })
  if (draftDrawing.value.overflow.length)
    list.push({
      message: `Текст не помещается на листе: ${draftDrawing.value.overflow.join(', ')}. Сократите реквизиты.`,
      path: 'titleBlock',
    })
  list.push(
    ...roadProblems.value.map(({ message, nodeIds, objectIds }) => ({
      message,
      nodeIds,
      placementIds: objectIds,
    })),
  )
  return list
})
/** Пункты «Проверить вручную» без действующей отметки: выпуск листа недоступен. */
const uncheckedItems = computed(() => props.report.unchecked)
const sheetRelease = computed(() =>
  reviewSheetRelease(
    props.report,
    draftDrawing.value.nodes.flatMap((node) => (node.t === 'text' ? [node.text] : [])),
    drawingIssues.value,
  ),
)
const issues = computed(() => sheetRelease.value.issues)
/** A draft still requires a printable drawing. Release also requires its project data checks. */
const outputBlockers = computed(() =>
  (releaseConfirmed.value ? issues.value : drawingIssues.value).map((issue) => issue.message),
)
/** Выпускной лист только после подтверждения, отметки всех проверок и без блокирующих замечаний. */
const release = computed(() => releaseConfirmed.value && sheetRelease.value.ready)
const drawing = computed(() =>
  release.value
    ? drawSheet(sheet.value, { ...drawingOptions.value, release: true })
    : draftDrawing.value,
)
const previewSize = computed(() =>
  zoom.value === 'fit'
    ? { width: '100%', height: 'auto' }
    : {
        width: `${1122.52 * zoom.value}px`,
        height: `${793.7 * zoom.value}px`,
      },
)

let signLoadGeneration = 0
async function loadSigns(): Promise<void> {
  const generation = ++signLoadGeneration
  const selectedScheme = props.scheme
  catalogState.value = 'loading'
  signSizes.value = new Map()
  brokenImages.value = new Set()
  catalogSource.value = null
  try {
    const [list, currentCatalog, library] = await Promise.all([
      listSigns(),
      getSignCatalogSource(),
      listDocuments().catch(() => []),
    ])
    const sizes = new Map(
      list.map((sign) => [sign.code, { width: sign.width, height: sign.height }]),
    )
    const broken = new Set<string>()
    // Каждый закреплённый код получает размеры своей версии, включая активные коды.
    await Promise.all(
      Object.entries(selectedScheme.signImages.revisions).map(async ([code, revision]) => {
        sizes.delete(code)
        try {
          const metadata = await getSignMetadata(code, revision)
          sizes.set(code, { width: metadata.width, height: metadata.height })
        } catch {
          broken.add(code)
        }
      }),
    )
    if (generation !== signLoadGeneration) return
    signSizes.value = sizes
    brokenImages.value = broken
    documents.value = library
    catalogSource.value = selectedScheme.signImages.catalog ?? currentCatalog
    catalogState.value = list.length === 2_000 ? 'partial' : 'ready'
  } catch {
    if (generation !== signLoadGeneration) return
    signSizes.value = new Map()
    catalogSource.value = null
    catalogState.value = 'unavailable'
  }
}

watch(() => JSON.stringify([props.scheme.id, props.scheme.signImages]), loadSigns, {
  immediate: true,
})

function signUrl(code: string): string | null {
  if (!signSizes.value.has(code) || brokenImages.value.has(code)) return null
  const revision = props.scheme.signImages.revisions[code]
  return signImageUrl(code, revision)
}

function imageFailed(code: string): void {
  brokenImages.value = new Set([...brokenImages.value, code])
}

/** PNG знаков загружаются заранее: лист не должен уйти в печать или файл с пустыми местами. */
async function prepareSheet(): Promise<boolean> {
  printError.value = ''
  const requestedRelease = releaseConfirmed.value
  const openScheme = props.scheme
  await Promise.all([
    props.reloadPu66Status(),
    ...(requestedRelease ? [reloadRules(), loadSigns()] : []),
  ])
  await nextTick()
  if (props.scheme !== openScheme) {
    printError.value = 'Проект изменился во время проверки. Повторите подготовку листа.'
    return false
  }
  if (requestedRelease && !release.value) {
    releaseConfirmed.value = false
    printError.value = props.report.unchecked.some((item) => item.id === 'pu66-status')
      ? 'Статус карточки изменился или недоступен. Проверьте замечания перед выпуском.'
      : 'Условия выпуска изменились. Проверьте замечания перед выпуском.'
    return false
  }
  if (requestedRelease && rulesError.value) {
    releaseConfirmed.value = false
    printError.value =
      'Не удалось повторно проверить нормативные параметры. Повторите выпуск после восстановления доступа.'
    return false
  }
  if (outputBlockers.value.length) {
    printError.value = outputBlockers.value[0]!
    return false
  }
  const schemeAtStart = props.scheme
  await nextTick()
  if (!paper.value) return false
  const images = [
    ...paper.value.querySelectorAll<SVGImageElement>(
      'image[data-sign-code], image[data-sign-base]',
    ),
  ]
  await Promise.all(
    images.map(async (image) => {
      const probe = new Image()
      probe.src = image.href.baseVal
      try {
        await probe.decode()
      } catch {
        imageFailed(image.dataset.signCode ?? image.dataset.signBase ?? '')
      }
    }),
  )
  await nextTick()
  if (outputBlockers.value.length) {
    printError.value = outputBlockers.value[0]!
    return false
  }
  if (missingSigns.value.length) {
    printError.value = `Не удалось загрузить PNG: ${missingSigns.value.join(', ')}.`
    return false
  }
  if (
    props.scheme !== schemeAtStart ||
    props.hasPendingInput ||
    requestedRelease !== release.value
  ) {
    printError.value = 'Проект изменился во время подготовки. Проверьте лист и повторите.'
    return false
  }
  return true
}

async function printDraft(): Promise<void> {
  if (await prepareSheet()) {
    printPermit = { scheme: props.scheme, release: release.value }
    try {
      window.print()
    } finally {
      printPermit = null
    }
  }
}

function fileName(extension: string): string {
  return sheetFileName(
    [
      'Схема',
      templateLabel(sheet.value.template).replace('.', ''),
      sheet.value.crossingFromPu66?.location || sheet.value.referenceId,
      release.value ? '' : 'черновик',
    ],
    extension,
  )
}

async function exportPng(): Promise<void> {
  if (exporting.value) return
  exporting.value = true
  try {
    if (!(await prepareSheet()) || !paper.value) return
    // Имя и режим фиксируются вместе со снимком листа: смена отметки или правка проекта во время
    // выгрузки отменяет её, чтобы файл не получил имя другого режима.
    const schemeAtStart = props.scheme
    const releaseAtStart = release.value
    const name = fileName('png')
    const blob = await timed('Выгрузка листа PNG', () =>
      sheetToPng(paper.value!, SHEET_WIDTH, SHEET_HEIGHT),
    )
    if (
      props.scheme !== schemeAtStart ||
      release.value !== releaseAtStart ||
      props.hasPendingInput ||
      outputBlockers.value.length
    ) {
      printError.value = 'Лист изменился во время выгрузки PNG. Проверьте его и повторите.'
      return
    }
    downloadBlob(blob, name)
  } catch (cause) {
    printError.value = cause instanceof Error ? cause.message : 'Не удалось сформировать PNG.'
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <section
    ref="host"
    :class="{ thumbnail: previewOnly, 'release-workspace': !previewOnly }"
    :aria-labelledby="previewOnly ? undefined : 'sheet-title'"
    :aria-hidden="previewOnly ? true : undefined"
  >
    <ReleaseChecklist
      v-if="!previewOnly"
      class="screen-only"
      :report="report"
      :issue-count="issues.length"
      :ready="sheetRelease.ready"
      :released="release"
      @navigate="emit('navigate', $event)"
    />
    <div class="paper-panel">
      <HelpLink v-if="!previewOnly" section="stage-review" />
      <h2 v-if="!previewOnly" class="screen-only" id="sheet-title">
        {{ release ? 'Выпускной лист A4' : 'Черновой лист A4' }}
      </h2>
      <div
        class="preview-scroll screen-preview"
        :id="previewOnly ? undefined : 'project-sheet-preview'"
        :tabindex="previewOnly ? undefined : -1"
        :class="{ blocked: outputBlockers.length }"
        aria-label="Просмотр листа A4"
      >
        <div class="preview-space" :style="previewSize">
          <svg
            ref="paper"
            class="sheet-paper"
            xmlns="http://www.w3.org/2000/svg"
            :viewBox="`0 0 ${SHEET_WIDTH} ${SHEET_HEIGHT}`"
            :style="previewSize"
            font-family="Arial, Helvetica, sans-serif"
            role="img"
            :aria-label="release ? 'Выпускной лист схемы' : 'Черновой лист схемы'"
          >
            <defs>
              <pattern
                :id="`${prefix}-hatch`"
                width="9"
                height="9"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(-45)"
              >
                <rect width="9" height="9" fill="#fff" />
                <line x1="0" y1="0" x2="0" y2="9" stroke="#222" stroke-width="1.3" />
              </pattern>
              <marker
                :id="`${prefix}-arrow`"
                viewBox="0 0 10 10"
                refX="10"
                refY="5"
                markerWidth="9"
                markerHeight="6"
                orient="auto-start-reverse"
                markerUnits="userSpaceOnUse"
              >
                <path d="M0,0 L10,5 L0,10 z" fill="#000" />
              </marker>
              <symbol :id="`${prefix}-cone`" viewBox="0 0 30 34">
                <path d="M11 2 L19 2 L27 28 L3 28 Z" fill="#e4032e" />
                <path d="M9.2 11 L20.8 11 L22.6 17 L7.4 17 Z" fill="#fff" />
                <rect x="1" y="28" width="28" height="5" fill="#333" />
              </symbol>
              <symbol :id="`${prefix}-reg`" viewBox="0 0 60 80">
                <circle cx="24" cy="10" r="7" fill="#222" />
                <path
                  d="M14 20 Q24 16 34 20 L36 50 L12 50 Z"
                  fill="#ff7a00"
                  stroke="#222"
                  stroke-width="1.5"
                />
                <rect x="15" y="30" width="18" height="3" fill="#e6e6e6" />
                <rect x="15" y="38" width="18" height="3" fill="#e6e6e6" />
                <path d="M14 50 L12 76 L19 76 L23 54 L27 76 L34 76 L34 50 Z" fill="#222" />
                <path d="M34 24 L48 32" stroke="#222" stroke-width="4" stroke-linecap="round" />
                <circle cx="54" cy="35" r="5.5" fill="#e30613" stroke="#fff" stroke-width="1.5" />
                <path d="M14 24 L8 44" stroke="#222" stroke-width="4" stroke-linecap="round" />
              </symbol>
              <symbol :id="`${prefix}-truck`" viewBox="0 0 120 50">
                <rect
                  x="4"
                  y="10"
                  width="72"
                  height="28"
                  fill="#f28c00"
                  stroke="#222"
                  stroke-width="2"
                />
                <rect
                  x="76"
                  y="16"
                  width="30"
                  height="22"
                  rx="3"
                  fill="#f28c00"
                  stroke="#222"
                  stroke-width="2"
                />
                <rect x="84" y="20" width="16" height="9" fill="#bfe0f5" stroke="#222" />
                <rect x="30" y="4" width="14" height="6" fill="#ffd200" stroke="#222" />
                <circle cx="22" cy="40" r="7" fill="#222" />
                <circle cx="90" cy="40" r="7" fill="#222" />
              </symbol>
            </defs>
            <rect :width="SHEET_WIDTH" :height="SHEET_HEIGHT" fill="#fff" />
            <SheetNodes
              :nodes="drawing.nodes"
              :sign-url="signUrl"
              :prefix="prefix"
              @image-error="imageFailed"
            />
          </svg>
        </div>
      </div>
    </div>
    <div v-if="!previewOnly" class="screen-only output-panel" id="release-controls" tabindex="-1">
      <fieldset class="release">
        <legend>Выпуск листа</legend>
        <label class="checkbox">
          <input
            v-model="releaseConfirmed"
            type="checkbox"
            :disabled="!sheetRelease.ready || exporting"
          />
          Я проверил лист: знаки, расстояния, реквизиты и применимость схемы к условиям работ
        </label>
        <p class="hint">
          {{
            uncheckedItems.length
              ? `Выпуск недоступен: не отмечены пункты «Проверить вручную» (${uncheckedItems.length}): ${uncheckedItems.map((item) => item.title).join('; ')}.`
              : issues.length
                ? 'Исправьте замечания к листу перед выпуском.'
                : release
                  ? 'Выпускной лист: без отметки «черновик» и служебных строк. Любое изменение проекта возвращает черновик.'
                  : 'После отметки лист печатается и выгружается без отметки «черновик». Отметка не сохраняется в проекте и не заменяет согласование.'
          }}
        </p>
      </fieldset>
      <div class="controls">
        <label for="sheet-zoom">
          Масштаб просмотра
          <select id="sheet-zoom" v-model.number="zoom">
            <option value="fit">По ширине</option>
            <option :value="0.6">60%</option>
            <option :value="0.75">75%</option>
            <option :value="0.9">90%</option>
            <option :value="1">100%</option>
            <option :value="1.25">125%</option>
          </select>
        </label>
        <button type="button" :disabled="catalogState === 'loading'" @click="loadSigns">
          Обновить PNG
        </button>
        <button
          type="button"
          class="print-button"
          :disabled="hasPendingInput || catalogState === 'loading'"
          @click="printDraft"
        >
          {{ release ? 'Печать листа A4' : 'Печать черновика A4' }}
        </button>
        <button
          type="button"
          :disabled="hasPendingInput || catalogState === 'loading' || exporting"
          @click="exportPng"
        >
          {{ exporting ? 'Формируется PNG…' : 'Скачать PNG' }}
        </button>
      </div>
      <div v-if="issues.length" class="release-issues">
        <h3>Что мешает выпуску</h3>
        <div
          v-for="(issue, index) in issues"
          :key="index"
          class="release-issue"
          :data-road-problems="issue.nodeIds ? '' : undefined"
        >
          {{ issue.message }}
          <button
            v-if="issue.path"
            type="button"
            @click="emit('navigate', { id: 'release', path: issue.path, title: issue.message })"
          >
            {{ issue.path === 'signImages' ? 'Открыть каталог' : 'Открыть в редакторе' }}
          </button>
          <button
            v-for="id in issue.nodeIds"
            :key="'node-' + id"
            type="button"
            :disabled="hasPendingInput"
            @click="emit('inspectRoadNode', id)"
          >
            Изменить узел №{{ id }}
          </button>
          <button
            v-for="id in issue.placementIds"
            :key="id"
            type="button"
            :disabled="hasPendingInput"
            @click="emit('inspectPlacement', id)"
          >
            К объекту № {{ id }}
          </button>
        </div>
      </div>
      <p class="hint">
        Пустые текстовые реквизиты допускается заполнить от руки на бумажном листе. Это не
        распространяется на расстояния, местоположение, типоразмер и объекты схемы.
      </p>
      <p v-if="catalogState === 'unavailable' || catalogState === 'partial'" class="hint">
        {{
          catalogState === 'unavailable'
            ? 'Локальный каталог знаков недоступен; на листе показаны коды вместо PNG.'
            : 'Каталог содержит не менее 2000 записей: полный список для печати не получен.'
        }}
      </p>
      <p v-if="catalogState === 'ready' && drawnOverBase.length" class="hint" role="status">
        Число нанесено программой поверх изображения стандарта: {{ drawnOverBase.join(', ') }}.
      </p>
      <p v-if="catalogState === 'ready' && drawnWithoutBase.length" class="hint" role="status">
        Нарисованы без изображения стандарта: {{ drawnWithoutBase.join(', ') }}. Извлеките в каталог
        знаки 3.24, 8.1.1 и 8.2.1 из ГОСТ Р 52290, чтобы вид совпадал со стандартом.
      </p>
      <p v-if="editionStatus.kind === 'outdated'" class="error" role="status">
        Знаки {{ scheme.signImages.catalog ? 'проекта закреплены' : 'каталога загружены' }} по
        версии {{ editionStatus.catalogEdition }}, а в библиотеке действует
        {{ documentLabel(editionStatus.document) }}.
        {{
          scheme.signImages.catalog
            ? 'После загрузки каталога новой версии проверьте знаки и закрепите версии PNG заново на этапе «Знаки и объекты».'
            : 'Извлеките знаки из ГОСТ новой версии в «Реестры» → «Импорт Excel и знаков».'
        }}
      </p>
      <p v-if="printError" class="error" role="alert">{{ printError }}</p>
    </div>

    <div v-if="!previewOnly" class="native-print-note">
      <strong>Выпускной лист не напечатан.</strong>
      <p>
        Для выпуска нужна повторная проверка статуса ПУ-66. Закройте это окно и нажмите «Печать
        листа A4» в редакторе.
      </p>
    </div>
    <div v-if="!previewOnly && outputBlockers.length" class="print-blocked-note">
      <strong>Печать остановлена.</strong>
      <p v-for="reason in outputBlockers" :key="reason">{{ reason }}</p>
    </div>
  </section>
</template>

<style scoped>
.paper-panel {
  min-width: 0;
}
@media screen {
  /* Keep the plate labels inside their SVG masks at fractional preview scales. */
  .sheet-paper :deep([data-drawn-sign] text) {
    text-rendering: geometricPrecision;
  }
  .release-workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }
  .release-checklist {
    grid-row: 1;
  }
  .release-workspace > .paper-panel {
    grid-row: 2;
  }
  .output-panel {
    grid-row: 3;
  }
}
@media screen and (min-width: 1151px) {
  .release-workspace {
    grid-template-columns: minmax(14rem, 0.36fr) minmax(0, 1fr);
    align-items: start;
  }
  .release-checklist {
    grid-column: 1;
    grid-row: 1;
  }
  .release-workspace > .paper-panel {
    grid-column: 2;
    grid-row: 1;
  }
  .output-panel {
    grid-column: 1/-1;
    grid-row: 2;
  }
}
.release-issue {
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--color-border);
}
.release-issue button {
  color: var(--color-primary);
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
  border-radius: 0.35rem;
  padding: 0.3rem 0.6rem;
  font: inherit;
  cursor: pointer;
}
h2 {
  margin: 0 0 0.6rem;
}
#sheet-title {
  scroll-margin-top: 1rem;
}
.hint {
  color: var(--color-text-muted);
  line-height: 1.5;
}
.error {
  color: var(--color-danger-text);
  font-weight: 600;
}
.controls {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 0.8rem;
  margin: 1rem 0;
}
.controls label {
  font-weight: 600;
}
.controls select {
  display: block;
  padding: 0.45rem;
  font: inherit;
}
.controls button {
  padding: 0.55rem 0.85rem;
  font: inherit;
  cursor: pointer;
}
.controls button:disabled {
  cursor: not-allowed;
}
.print-button {
  color: var(--color-on-primary);
  border: 1px solid var(--color-primary);
  border-radius: 0.35rem;
  background: var(--color-primary);
}
.preview-scroll {
  overflow-x: auto;
  background: var(--color-surface-muted);
  padding: 0.8rem;
}
.thumbnail .preview-scroll {
  overflow: hidden;
  padding: 0;
  background: white;
}
.thumbnail .sheet-paper {
  box-shadow: none;
}
.preview-space {
  position: relative;
}
.sheet-paper {
  color-scheme: light;
  color: black;
  display: block;
  background: white;
  box-shadow: 0 3px 12px #8e9eae;
}
.sheet-paper :deep(text) {
  white-space: pre;
}
.release {
  margin: 0 0 1rem;
  padding: 0.6rem 0.9rem;
  border: 1px solid var(--color-border);
  border-radius: 0.45rem;
}
.release legend {
  font-weight: 600;
}
.release .checkbox {
  display: flex;
  gap: 0.5rem;
  align-items: flex-start;
}
.print-blocked-note,
.native-print-note {
  display: none;
}
@media print {
  #project-sheet-preview:focus {
    outline: none;
  }
  .native-print-blocked .preview-scroll,
  .native-print-blocked .print-blocked-note {
    display: none !important;
  }
  .native-print-blocked .native-print-note {
    display: block;
    font:
      14pt/1.4 Arial,
      sans-serif;
  }
  .screen-only {
    display: none !important;
  }
  /* Ctrl+P в обход кнопки: вместо листа с ошибками печатается причина остановки. */
  .print-blocked-note {
    display: block;
    font:
      14pt/1.4 Arial,
      sans-serif;
  }
  .preview-scroll.blocked {
    display: none !important;
  }
  .preview-scroll {
    width: 297mm;
    height: 210mm;
    padding: 0;
    overflow: hidden;
    background: white;
  }
  .preview-space,
  .sheet-paper {
    width: 297mm !important;
    height: 209mm !important;
  }
  .sheet-paper {
    box-shadow: none;
    break-inside: avoid;
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
  .sheet-paper :deep(.draft-mark) {
    display: inline;
  }
}
</style>
