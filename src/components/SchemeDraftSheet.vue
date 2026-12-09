<script setup lang="ts">
import HelpLink from './HelpLink.vue'
import { useSheetCatalog } from '../composables/useSheetCatalog'
import { useSheetOutput } from '../composables/useSheetOutput'
import { timed } from '../services/diagnostics'
import { useNormativeRules } from '../composables/useNormativeRules'
import {
  reviewSheetRelease,
  type ReviewReport,
  type ReleaseIssue,
} from '../application/review-report'
import { templateLabel } from '../domain/registry'
import { computed, ref, watch } from 'vue'
import type { Scheme } from '../domain/model'
import { drawableWithoutImage, drawnSignBase } from '../domain/sign-code'
import {
  projectDraftSheet,
  drawSheet,
  objectsOutside,
  overlappingPosts,
  SHEET_HEIGHT,
  SHEET_WIDTH,
} from '../domain/sheet'
import { downloadBlob, sheetFileName, sheetToPng } from '../services/sheet-png'
import { documentLabel } from '../domain/normative-documents'
import SheetPaper from './SheetPaper.vue'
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
const paperView = ref<InstanceType<typeof SheetPaper> | null>(null)
const paper = computed(() => paperView.value?.paper ?? null)
const host = ref<HTMLElement | null>(null)
const zoom = ref<number | 'fit'>(props.previewOnly ? 0.19 : 'fit')
const {
  signSizes,
  brokenImages,
  catalogState,
  catalogSource,
  editionStatus,
  loadSigns,
  signUrl,
  imageFailed,
} = useSheetCatalog(() => props.scheme)
/** Составитель подтвердил проверку листа; сбрасывается при любом изменении проекта. */
const releaseConfirmed = ref(false)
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

function pngFileName(): string {
  return sheetFileName(
    [
      'Схема',
      templateLabel(sheet.value.template).replace('.', ''),
      sheet.value.crossingFromPu66?.location || sheet.value.referenceId,
      release.value ? '' : 'черновик',
    ],
    'png',
  )
}

const { printDraft, exportPng, exporting, printError } = useSheetOutput(
  host,
  paper,
  releaseConfirmed,
  computed(() => ({
    scheme: props.scheme,
    previewOnly: Boolean(props.previewOnly),
    pending: props.hasPendingInput,
    release: release.value,
    blockers: outputBlockers.value,
    missingSigns: missingSigns.value,
    rulesError: Boolean(rulesError.value),
    pu66Unchecked: props.report.unchecked.some((item) => item.id === 'pu66-status'),
  })),
  {
    async refresh(requestedRelease) {
      await Promise.all([
        props.reloadPu66Status(),
        ...(requestedRelease ? [reloadRules(), loadSigns()] : []),
      ])
    },
    imageFailed,
    print: () => window.print(),
    pngFileName,
    renderPng: (paper) =>
      timed('Выгрузка листа PNG', () => sheetToPng(paper, SHEET_WIDTH, SHEET_HEIGHT)),
    download: downloadBlob,
  },
)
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
          <SheetPaper
            ref="paperView"
            :drawing="drawing"
            :release="release"
            :sign-url="signUrl"
            :style="previewSize"
            @image-error="imageFailed"
          />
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
