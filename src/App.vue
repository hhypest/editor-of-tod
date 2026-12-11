<script setup lang="ts">
import { templateLabel } from './domain/registry'
import { computed, nextTick, provide, useTemplateRef, watch } from 'vue'
import AppearanceMenu from './components/AppearanceMenu.vue'
import UiButton from './components/UiButton.vue'
import { useAppearanceStore } from './stores/appearance'
import { stageReadiness } from './presentation/review/stage-readiness'
import { editorStages, stageLabels } from './presentation/editor-navigation'
import { storeToRefs } from 'pinia'
import { useEditorNavigationStore } from './stores/editor-navigation'
import { useCatalogRefreshStore } from './stores/catalog-refresh'
import { useProjectDocumentStore } from './stores/project-document'
import { useProjectSessionUiStore } from './stores/project-session-ui'
import ContextHelpDialog from './components/ContextHelpDialog.vue'
import { openBlockHelp } from './help/context-help'
import HelpPage from './components/HelpPage.vue'
import { usePu66Status } from './composables/usePu66Status'
import SchemeDraftSheet from './components/SchemeDraftSheet.vue'
import { reviewProject } from './application/review-report'
import { useProjectSession } from './composables/useProjectSession'
import { useNormativeRules } from './composables/useNormativeRules'
import { useEditorBootstrap } from './composables/useEditorBootstrap'
import SetupWorkspace from './components/SetupWorkspace.vue'
import ProjectHub from './components/editor/ProjectHub.vue'
import RegistryHub from './components/editor/RegistryHub.vue'
import EditorWorkspace from './components/editor/EditorWorkspace.vue'
import { useEditorNavigation } from './composables/useEditorNavigation'
const contextHelp = useTemplateRef<InstanceType<typeof ContextHelpDialog>>('contextHelp')
provide(openBlockHelp, (id, trigger) => {
  void contextHelp.value?.show(id, trigger)
})
const catalogs = useCatalogRefreshStore()
const navigationState = storeToRefs(useEditorNavigationStore())
const { signCatalogVersion, pu66CatalogVersion } = storeToRefs(catalogs)
const { rules: normativeRules } = useNormativeRules()
const { setupOpen, setupStatus, setupError, openSetup, closeSetup } = useEditorBootstrap()
const appearance = useAppearanceStore()
const { saveLocally, projectHubCommands, editorWorkspaceCommands } = useProjectSession(
  async (reason) => {
    if (reason === 'assembled') {
      showView('review')
      await nextTick()
      document.getElementById('project-sheet-preview')?.focus()
    } else showView(reason === 'new' ? 'source' : appearance.lastStage)
  },
)
const { imported, modifiedSinceLocalSave, localRevision, editorDirty, placementDirty } =
  storeToRefs(useProjectDocumentStore())
const { localBusy, localError, localNotice, saveState } = storeToRefs(useProjectSessionUiStore())
const {
  activeView,
  projectTab,
  registryTab,
  registriesVisited,
  helpSection,
  helpOpenKey,
  findingNotice,
  chooseProjectTab,
  openMyProjects,
  showView,
  openHelp,
  openSetupImport,
  navigateToFinding,
} = useEditorNavigation({ imported, placementDirty }, navigationState)
watch(
  activeView,
  (view) => {
    const stage = editorStages.find((stage) => stage === view)
    if (stage) appearance.lastStage = stage
  },
  { flush: 'sync' },
)

const { findings: pu66Findings, reload: reloadPu66Status } = usePu66Status(
  computed(() => imported.value?.scheme.crossing.referenceId ?? ''),
)
const report = computed(() =>
  imported.value
    ? reviewProject(imported.value.scheme, normativeRules.value, pu66Findings.value)
    : null,
)
const readiness = computed(() => report.value && stageReadiness(report.value))
</script>

<template>
  <main class="app-shell" :class="{ 'setup-active': setupOpen }">
    <a
      class="skip-link"
      :href="setupOpen && setupStatus ? '#setup-workspace-title' : '#workspace-content'"
    >
      Перейти к рабочей области
    </a>
    <ContextHelpDialog ref="contextHelp" />
    <header class="topbar">
      <div class="brand-line">
        <strong class="brand">СОДД <span>/ редактор</span></strong>
        <span v-if="imported" class="project-name">{{ imported.scheme.crossing.referenceId }}</span>
        <span v-else class="project-name">{{
          setupOpen ? 'Настройка рабочего места' : 'Локальное рабочее место'
        }}</span>
      </div>
      <div class="top-actions">
        <template v-if="!setupOpen">
          <span v-if="imported" class="save-state" role="status">
            {{ saveState }}
          </span>
          <button
            type="button"
            class="header-button"
            :aria-current="activeView === 'projects' ? 'page' : undefined"
            @click="showView('projects')"
          >
            Проекты
          </button>
          <button
            type="button"
            class="header-button"
            :aria-current="activeView === 'registries' ? 'page' : undefined"
            @click="showView('registries')"
          >
            Реестры
          </button>
          <button
            type="button"
            class="header-button"
            :aria-current="activeView === 'help' ? 'page' : undefined"
            title="Справка по текущему экрану"
            @click="openHelp()"
          >
            Справка
          </button>
          <UiButton
            v-if="imported"
            primary
            :disabled="editorDirty || localBusy"
            @click="saveLocally"
          >
            Сохранить проект
          </UiButton>
        </template>
        <AppearanceMenu />
      </div>
    </header>

    <SetupWorkspace
      v-if="setupOpen && setupStatus"
      :status="setupStatus"
      :refresh-key="signCatalogVersion + pu66CatalogVersion"
      @signs-updated="catalogs.signsUpdated"
      @pu66-updated="catalogs.pu66Updated"
      @exit="closeSetup"
      @finish="closeSetup"
    />
    <div
      v-show="!setupOpen"
      class="app-layout"
      :class="{ 'sheet-layout': activeView === 'review' || activeView === 'objects' }"
    >
      <aside class="sidebar" aria-label="Этапы работы">
        <p class="sidebar-caption">{{ imported ? 'Схема · 4 этапа' : 'Начало работы' }}</p>
        <nav class="steps" aria-label="Подготовка схемы">
          <button
            v-for="(stage, index) in editorStages"
            :key="stage"
            type="button"
            class="step"
            :data-stage="stage"
            :class="{ selected: activeView === stage }"
            :disabled="!imported"
            :aria-current="activeView === stage ? 'step' : undefined"
            @click="showView(stage)"
          >
            <span class="step-number">{{ index + 1 }}</span><span
              ><strong>{{ stageLabels[stage][0] }}</strong
              ><small>{{ stageLabels[stage][1] }}</small
              ><small v-if="readiness" class="step-count"
                >Заполнить: {{ readiness[stage].fill.length }} · Проверить:
                {{ readiness[stage].verify.length }}</small
              ></span
            >
          </button>
        </nav>
        <div class="sidebar-bottom">
          <p class="sidebar-caption">Рабочее место</p>
          <button
            type="button"
            :class="{ selected: activeView === 'projects' && projectTab === 'local' }"
            @click="openMyProjects"
          >
            Мои проекты
          </button>
          <button
            type="button"
            :class="{ selected: activeView === 'registries' }"
            @click="showView('registries')"
          >
            Локальные реестры
          </button>
          <button type="button" :class="{ selected: activeView === 'help' }" @click="openHelp()">
            Справка
          </button>
        </div>
      </aside>

      <div id="workspace-content" class="content" tabindex="-1">
        <p v-if="localError" class="feedback error" role="alert">{{ localError }}</p>
        <p v-if="localNotice" class="feedback notice" role="status">{{ localNotice }}</p>
        <p v-if="findingNotice" class="feedback notice" role="status">
          {{ findingNotice }}
          <button type="button" @click="findingNotice = ''">Скрыть</button>
        </p>

        <ProjectHub
          v-show="activeView === 'projects'"
          :commands="projectHubCommands"
          :setup-status="setupStatus"
          :setup-error="setupError"
          @open-setup="openSetup"
          @choose-tab="chooseProjectTab"
          @setup-import="openSetupImport"
          @help="openHelp"
        />
        <RegistryHub
          v-if="registriesVisited"
          v-show="activeView === 'registries'"
          @choose-tab="registryTab = $event"
          @signs-updated="catalogs.signsUpdated"
          @pu66-updated="catalogs.pu66Updated"
        />
        <HelpPage v-if="activeView === 'help'" :section="helpSection" :open-key="helpOpenKey" />
        <EditorWorkspace
          v-if="imported && report && readiness"
          :readiness="readiness"
          :setup-open="setupOpen"
          :report="report"
          :reload-pu66-status="reloadPu66Status"
          :commands="editorWorkspaceCommands"
          @show="showView"
          @navigate="navigateToFinding"
        />
      </div>

      <aside
        v-show="activeView !== 'review' && activeView !== 'objects'"
        class="preview"
        aria-label="Предпросмотр схемы"
      >
        <template v-if="imported && report">
          <div class="preview-heading">
            <strong>Лист схемы</strong
            ><span class="variant-badge">{{ templateLabel(imported.scheme.template.code) }}</span>
          </div>
          <SchemeDraftSheet
            :key="`mini-${signCatalogVersion}`"
            class="mini-sheet"
            :report="report"
            :reload-pu66-status="reloadPu66Status"
            :scheme="imported.scheme"
            :has-pending-input="editorDirty"
            :local-revision="localRevision"
            :modified-since-local-save="modifiedSinceLocalSave"
            preview-only
          />
          <p class="preview-note">
            Условный черновик обновляется после применения правок. Масштаб здесь уменьшен.
          </p>
          <button type="button" class="preview-open" @click="showView('review')">
            Открыть лист A4 и печать →
          </button>
          <div class="preview-check">
            <strong>Проверка заполнения</strong
            ><span>{{
              report.toFill.length
                ? `Нужно уточнить: ${report.toFill.length}`
                : 'Поля из списка заполнены'
            }}</span
            ><small>Нормативная проверка выполняется отдельно.</small>
          </div>
          <p v-if="imported.scheme.crossing.source === 'local-pu66'" class="private-note">
            В проекте есть ограниченные сведения ПУ-66. Не публикуйте файл проекта и лист без
            разрешённой передачи.
          </p>
        </template>
        <div v-else class="preview-empty">
          <span class="preview-mark">СОДД</span><strong>Начните с проекта</strong>
          <p>
            После открытия здесь появится уменьшенный лист схемы. Печатный A4 находится на четвёртом
            этапе.
          </p>
        </div>
      </aside>
    </div>
  </main>
</template>

<style scoped src="./styles/editor-common.css" />
<style scoped src="./styles/App.css" />
<style scoped>
.app-shell.setup-active {
  background: var(--color-background);
}
.setup-active .topbar {
  min-height: 3rem;
  padding: 0.5rem 1.5rem;
}
</style>
