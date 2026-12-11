<script setup lang="ts">
import TaperConeControls from '../TaperConeControls.vue'
import HelpLink from '../HelpLink.vue'
import SheetLayersPanel from '../SheetLayersPanel.vue'
import {
  initialSheetLayers,
  layerEditable,
  lockedLayerChange,
} from '../../presentation/sheet-layers'
import { ref, watch, computed, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { storeToRefs } from 'pinia'
import { useProjectDocumentStore } from '../../stores/project-document'
import { useProjectSessionUiStore } from '../../stores/project-session-ui'
import { useEditorNavigationStore } from '../../stores/editor-navigation'
import { useCatalogRefreshStore } from '../../stores/catalog-refresh'
import { templateLabel } from '../../domain/registry'
import type { ReviewReport } from '../../application/review-report'
import type { ReviewLocation } from '../../presentation/review/map-review-target'
import type { EditorWorkspaceCommands } from '../../composables/project-view-commands'
import StageNavigation from './StageNavigation.vue'
import type { StageReadiness } from '../../presentation/review/stage-readiness'
import {
  editorStages,
  type EditorStage,
  type EditorView,
} from '../../presentation/editor-navigation'
import Pu66Linker from '../Pu66Linker.vue'
import TemplateChoice from '../TemplateChoice.vue'
import SchemeWorkspace from '../SchemeWorkspace.vue'
import PlacementEditor from '../PlacementEditor.vue'
import RoadNodeEditor from '../RoadNodeEditor.vue'
import RoadAutomation from '../RoadAutomation.vue'
import TeeProposals from '../TeeProposals.vue'
import JunctionWarningProposals from '../JunctionWarningProposals.vue'
import SchemeReview from '../SchemeReview.vue'
import SchemeDetailsEditor from '../SchemeDetailsEditor.vue'
import SchemeDraftSheet from '../SchemeDraftSheet.vue'
import ProjectDataInspector from '../ProjectDataInspector.vue'
const props = defineProps<{
  setupOpen?: boolean
  readiness: Record<EditorStage, StageReadiness>
  report: ReviewReport
  reloadPu66Status: () => Promise<void>
  commands: EditorWorkspaceCommands
}>()
const emit = defineEmits<{ show: [view: EditorView]; navigate: [finding: ReviewLocation] }>()
const documentStore = useProjectDocumentStore()
const {
  imported,
  selectedFileName,
  localRevision,
  editorDirty,
  history,
  selectedPlacementId,
  selectedRoadNodeId,
  detailsDirty,
  placementDirty,
  roadNodeDirty,
  recoverySeed,
  pendingPlacement,
  pendingRoadNode,
  pendingDetails,
  modifiedSinceLocalSave,
} = storeToRefs(documentStore)
const { localBusy, signPinMessage, templateMessage, templateError } = storeToRefs(
  useProjectSessionUiStore(),
)
const { activeView } = storeToRefs(useEditorNavigationStore())
const { signCatalogVersion, pu66CatalogVersion } = storeToRefs(useCatalogRefreshStore())
const {
  saveAsNew,
  exportCurrentProject,
  exportOriginalProject,
  stepBack,
  stepForward,
  onPu66Linked,
  buildDraftTemplate,
  pinCurrentSigns,
  onProjectApplied,
  onDetailsApplied,
} = props.commands
const frontMetres = computed(
  () =>
    imported.value?.scheme.parameters.workZones[imported.value.scheme.template.code]?.workMetres,
)
const detailsMode = computed<'source' | 'geometry' | 'title'>(() =>
  activeView.value === 'source' ? 'source' : activeView.value === 'geometry' ? 'geometry' : 'title',
)
const activeStage = computed(() => editorStages.find((stage) => stage === activeView.value))
const layers = ref(initialSheetLayers())
watch(
  () => imported.value?.scheme.id,
  () => {
    layers.value = initialSheetLayers()
  },
)
const signsEditable = computed(() => layerEditable(layers.value, 'signs'))
const conesEditable = computed(() => layerEditable(layers.value, 'cones'))
function applyDetails(scheme: Parameters<typeof onDetailsApplied>[0], cancelled?: () => void) {
  if (Object.values(layers.value).some((layer) => layer.locked) && imported.value) {
    const before = imported.value.scheme
    onDetailsApplied(scheme, cancelled, (next) => lockedLayerChange(before, next, layers.value))
  } else if (cancelled) onDetailsApplied(scheme, cancelled)
  else onDetailsApplied(scheme)
}
const inProject = computed(() => !!activeStage.value)
function historyKey(event: KeyboardEvent) {
  if (
    props.setupOpen ||
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    !(event.ctrlKey || event.metaKey) ||
    !imported.value ||
    !inProject.value ||
    editorDirty.value ||
    localBusy.value
  )
    return
  if (
    event.target instanceof Element &&
    event.target.closest(
      'input:not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"], dialog, [role="dialog"]',
    )
  )
    return
  const redo = event.code === 'KeyY' || (event.code === 'KeyZ' && event.shiftKey)
  if (redo ? !history.value?.future.length : event.code !== 'KeyZ' || !history.value?.past.length)
    return
  event.preventDefault()
  if (redo) stepForward()
  else stepBack()
}
onMounted(() => globalThis.window?.addEventListener?.('keydown', historyKey))
onBeforeUnmount(() => globalThis.window?.removeEventListener?.('keydown', historyKey))
async function inspectPlacement(id: number) {
  if (editorDirty.value || localBusy.value) return
  selectedPlacementId.value = id
  emit('show', 'objects')
  await nextTick()
  const button = document.querySelector<HTMLElement>('[data-placement-choice="' + id + '"]')
  button?.focus()
  button?.scrollIntoView({ block: 'center' })
}
function inspectRoadNode(id: number) {
  if (editorDirty.value || localBusy.value) return
  selectedRoadNodeId.value = id
  emit('show', 'objects')
}
</script>

<template>
  <template v-if="imported">
    <div v-show="inProject" class="project-bar">
      <div>
        <span class="eyebrow">{{ selectedFileName }}</span><strong
          >Переезд {{ imported.scheme.crossing.referenceId }} ·
          {{ templateLabel(imported.scheme.template.code) }}</strong
        ><span class="project-meta"
          >Фронт {{ frontMetres ?? 'не указан' }} м · объектов
          {{ imported.scheme.placements.length }} · версия
          {{ localRevision ?? 'не сохранена' }}</span
        >
      </div>
      <details class="more-actions">
        <summary>Действия с проектом</summary>
        <HelpLink section="saving" />
        <div class="more-buttons">
          <button type="button" :disabled="editorDirty || localBusy" @click="saveAsNew">
            Сохранить как новый проект
          </button>
          <button type="button" :disabled="editorDirty || localBusy" @click="exportCurrentProject">
            Скачать файл проекта
          </button>
          <button
            v-if="imported.scheme.source.kind === 'legacy-html-v1'"
            type="button"
            @click="exportOriginalProject"
          >
            Скачать исходный файл
          </button>
          <button
            type="button"
            :disabled="editorDirty || localBusy || !history?.past.length"
            aria-keyshortcuts="Control+Z Meta+Z"
            @click="stepBack"
          >
            Отменить действие
          </button>
          <button
            type="button"
            :disabled="editorDirty || localBusy || !history?.future.length"
            aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z"
            @click="stepForward"
          >
            Повторить действие
          </button>
        </div>
      </details>
    </div>
    <p v-if="signPinMessage" v-show="inProject" class="feedback pending" role="status">
      {{ signPinMessage }}
    </p>
    <p v-show="inProject && editorDirty" class="feedback pending" role="status">
      Есть неприменённый ввод. Завершите или отмените ввод в изменённой форме перед сохранением и
      печатью.
    </p>

    <section
      v-show="activeView === 'source'"
      class="view stage"
      aria-label="Этап 1. Исходные данные"
    >
      <div class="view-heading">
        <p class="eyebrow">Этап 1 из 4</p>
        <h1>Исходные данные</h1>
        <p>
          Уточните место работ, направления и закрепите разрешённые сведения из локальной карточки
          ПУ-66.
        </p>
      </div>
      <details v-if="imported.warnings.length" class="opening-notes">
        <summary>Сообщения при открытии · {{ imported.warnings.length }}</summary>
        <ul>
          <li v-for="warning in imported.warnings" :key="warning">{{ warning }}</li>
        </ul>
      </details>
      <Pu66Linker
        class="module"
        :scheme="imported.scheme"
        :locked="editorDirty || localBusy"
        :refresh-key="pu66CatalogVersion"
        @apply="onPu66Linked"
      />
    </section>

    <section
      v-show="activeView === 'geometry'"
      class="view stage"
      aria-label="Этап 2. Схема движения"
    >
      <div class="view-heading">
        <p class="eyebrow">Этап 2 из 4</p>
        <h1>Схема движения</h1>
        <p>
          Размеры и параметры выбранного рисунка ОДМ. Если черновой шаблон уже собран, после
          изменения поля его типовые объекты перестраиваются по новым параметрам; ручные объекты
          остаются на месте.
        </p>
      </div>
      <div class="variant-summary">
        <span>Вариант по проекту</span
        ><strong>{{ templateLabel(imported.scheme.template.code) }}</strong
        ><span>Фронт {{ frontMetres ?? 'не указан' }} м</span>
      </div>
      <details class="reference">
        <summary>Как выбран Б.33 или Б.34</summary>
        <TemplateChoice />
      </details>
    </section>

    <section
      v-show="activeView === 'objects'"
      class="view stage"
      aria-label="Этап 3. Знаки и объекты"
    >
      <div class="view-heading">
        <p class="eyebrow">Этап 3 из 4</p>
        <h1>Знаки и объекты</h1>
        <p>
          Выберите объект на листе A4 для перемещения или изменения свойств. Знак из палитры можно
          перетащить на стойку.
        </p>
      </div>
      <SchemeWorkspace
        :key="`workspace-${signCatalogVersion}`"
        class="module"
        :scheme="imported.scheme"
        :selected-id="selectedPlacementId"
        :layers="layers"
        :locked="editorDirty || localBusy"
        @apply="onProjectApplied"
        @select="selectedPlacementId = $event"
        :local-revision="localRevision"
        :modified-since-local-save="modifiedSinceLocalSave"
        @select-road-node="selectedRoadNodeId = $event"
      >
        <template #setup>
          <SheetLayersPanel v-model="layers" :disabled="editorDirty || localBusy" />
          <section class="module" aria-label="Черновая расстановка">
            <HelpLink section="stage-objects" />
            <h2>Черновая расстановка по Б.33/Б.34</h2>
            <p>
              Укажите местоположение и решение о регулировании на этапе 2. Расстановка по ОДМ
              218.6.019-2016 (рис. Б.33/Б.34) использует условные координаты; проверьте условия
              дороги и применимость каждого знака. Повторная сборка заменит только объекты шаблона,
              ручные правки останутся.
            </p>
            <button
              type="button"
              :disabled="editorDirty || localBusy || !signsEditable"
              @click="buildDraftTemplate"
            >
              Собрать черновой шаблон
            </button>
            <button type="button" :disabled="editorDirty || localBusy" @click="pinCurrentSigns">
              Закрепить версии PNG
            </button>
            <TaperConeControls
              :key="imported.scheme.id"
              :scheme="imported.scheme"
              :locked="editorDirty || localBusy || !conesEditable"
              @apply="onProjectApplied"
            />
            <p v-if="templateMessage" role="status">{{ templateMessage }}</p>
            <p v-if="templateError" class="error" role="alert">{{ templateError }}</p>
          </section>
        </template>
        <PlacementEditor
          :key="`placements-${signCatalogVersion}`"
          class="module"
          :scheme="imported.scheme"
          :locked="detailsDirty || roadNodeDirty || localBusy"
          :selected-placement-id="selectedPlacementId"
          :layers="layers"
          :recovery="recoverySeed"
          @apply="onProjectApplied"
          @dirty="(blocked, editing) => documentStore.fieldState('placement', blocked, editing)"
          @draft="pendingPlacement = $event"
          @select="selectedPlacementId = $event"
        />
        <RoadNodeEditor
          data-road-node-editor
          class="module"
          :scheme="imported.scheme"
          :locked="detailsDirty || placementDirty || localBusy"
          :layers="layers"
          :selected-node-id="selectedRoadNodeId"
          :recovery="recoverySeed"
          @apply="onProjectApplied"
          @dirty="roadNodeDirty = $event"
          @draft="pendingRoadNode = $event"
          @select="selectedRoadNodeId = $event"
        />
        <template #proposals>
          <RoadAutomation
            :scheme="imported.scheme"
            :locked="editorDirty || localBusy || !signsEditable"
            @apply="onProjectApplied"
          />
          <JunctionWarningProposals
            v-if="!imported.scheme.roadLayout.automation"
            :scheme="imported.scheme"
            :locked="editorDirty || localBusy || !signsEditable"
            @apply="onProjectApplied"
          />
          <TeeProposals
            v-if="!imported.scheme.roadLayout.automation"
            class="module"
            :scheme="imported.scheme"
            :locked="editorDirty || localBusy || !signsEditable"
            @apply="onProjectApplied"
          />
        </template>
      </SchemeWorkspace>
    </section>

    <section
      v-show="activeView === 'review'"
      class="view stage"
      aria-label="Этап 4. Проверка и лист"
    >
      <div class="view-heading">
        <p class="eyebrow">Этап 4 из 4</p>
        <h1>Проверка и лист A4</h1>
      </div>
    </section>

    <SchemeDraftSheet
      :report="report"
      :reload-pu66-status="reloadPu66Status"
      v-show="activeView === 'review'"
      :key="`sheet-${signCatalogVersion}`"
      class="module print-host"
      :scheme="imported.scheme"
      :has-pending-input="editorDirty"
      :local-revision="localRevision"
      :modified-since-local-save="modifiedSinceLocalSave"
      @navigate="emit('navigate', $event)"
      @inspect-placement="inspectPlacement"
      @inspect-road-node="inspectRoadNode"
    />
    <SchemeDetailsEditor
      v-show="activeView === 'source' || activeView === 'geometry' || activeView === 'review'"
      class="module details-module"
      :scheme="imported.scheme"
      :mode="detailsMode"
      :dimensions-locked="layers.dimensions.locked"
      :recovery="recoverySeed"
      :locked="placementDirty || roadNodeDirty || localBusy"
      :template-notice="templateError || templateMessage"
      :template-notice-error="Boolean(templateError)"
      @apply="applyDetails"
      @dirty="(blocked, editing) => documentStore.fieldState('details', blocked, editing)"
      @draft="pendingDetails = $event"
    />
    <SchemeReview
      v-show="activeView === 'review'"
      :report="report"
      class="module"
      :scheme="imported.scheme"
      :has-pending-input="editorDirty"
      :locked="localBusy"
      @navigate="emit('navigate', $event)"
      @apply="onProjectApplied"
    />
    <ProjectDataInspector
      v-show="activeView === 'review'"
      class="data-inspector"
      :scheme="imported.scheme"
    />

    <StageNavigation
      v-if="activeStage"
      :stage="activeStage"
      :remaining="readiness[activeStage]"
      :pending="editorDirty"
      @show="emit('show', $event)"
    />
  </template>
</template>

<style scoped src="../../styles/editor-common.css" />
<style scoped src="../../styles/EditorWorkspace.css" />
