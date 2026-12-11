import type { Ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useProjectSessionUiStore, type ProjectSessionUiRefs } from '../stores/project-session-ui'
import type { ImportResult } from '../domain/import'
import type { Scheme } from '../domain/model'
import type { NormativeRules } from '../domain/normative-rules'
import { prepareTemplateEdit } from '../application/project-template-edit'
import {
  hasDraftTemplate,
  planTemplateRebuild,
  previewTemplateRebuild,
} from '../domain/template-rebuild'
import { TemplateBuildError } from '../domain/template-placements'
import { usedSignCodes } from '../domain/sign-images'
import { PinProjectSigns, type SignCatalogRepository } from '../application/sign-pinning'
import { reportError } from '../services/diagnostics'

export interface TemplateEditor {
  imported: Readonly<Ref<ImportResult | null>>
  editorDirty: Readonly<Ref<boolean>>
  localBusy: Readonly<Ref<boolean>>
  selectedPlacementId: Ref<number | null>
  normativeRules: Readonly<Ref<NormativeRules>>
  onProjectApplied(scheme: Scheme): void
}

/** UI feedback and selection around the existing pure template rules and pinning workflow. */
export function useTemplateActions(
  editor: TemplateEditor,
  repository: SignCatalogRepository,
  state: Pick<
    ProjectSessionUiRefs,
    'templateMessage' | 'templateError' | 'signPinMessage'
  > = storeToRefs(useProjectSessionUiStore()),
) {
  const {
    imported,
    editorDirty,
    localBusy,
    selectedPlacementId,
    normativeRules,
    onProjectApplied,
  } = editor
  const { templateMessage, templateError, signPinMessage } = state
  /**
   * Правки этапа 2: если шаблон уже собран и изменились параметры раскладки, типовые объекты
   * перестраиваются в том же действии истории (П5, issue #106). Ручные объекты не трогаются.
   */
  function onDetailsApplied(
    scheme: Scheme,
    cancelled?: () => void,
    blockedLayer?: (next: Scheme) => string | undefined,
  ): void {
    if (!imported.value) return
    let edit: ReturnType<typeof prepareTemplateEdit>
    try {
      edit = prepareTemplateEdit(
        imported.value.scheme,
        scheme,
        normativeRules.value,
        selectedPlacementId.value,
      )
    } catch (cause) {
      // Непредвиденная ошибка перестройки не должна терять применённые правки этапа 2.
      reportError('Перестройка шаблона после правок этапа 2', cause)
      edit = {
        scheme,
        clearSelection: false,
        message: '',
        error:
          'Правки применены, но типовые объекты не перестроены и остались прежними. Соберите шаблон на этапе 3.',
      }
    }
    const layer = blockedLayer?.(edit.scheme)
    if (layer) {
      cancelled?.()
      templateError.value =
        'Правка затрагивает заблокированный слой «' +
        layer +
        '». Разблокируйте его на этапе «Знаки и объекты».'
      templateMessage.value = ''
      return
    }
    if (
      edit.message &&
      !window.confirm(previewTemplateRebuild(imported.value.scheme, edit.scheme))
    ) {
      cancelled?.()
      return
    }
    onProjectApplied(edit.scheme)
    if (edit.clearSelection) selectedPlacementId.value = null
    templateMessage.value = edit.message
    templateError.value = edit.error
  }

  function buildDraftTemplate(): void {
    if (!imported.value || editorDirty.value || localBusy.value) return
    templateMessage.value = ''
    templateError.value = ''
    try {
      const {
        scheme: rebuilt,
        changes: { keptSlots, staleSlots },
      } = planTemplateRebuild(imported.value.scheme, normativeRules.value)
      if (
        hasDraftTemplate(imported.value.scheme) &&
        !window.confirm(previewTemplateRebuild(imported.value.scheme, rebuilt))
      )
        return
      if (rebuilt !== imported.value.scheme) onProjectApplied(rebuilt)
      if (!rebuilt.placements.some((p) => p.id === selectedPlacementId.value))
        selectedPlacementId.value = null
      templateMessage.value =
        'Черновая расстановка обновлена; ручные объекты сохранены. Сверьте каждый знак, место и расстояние.' +
        (keptSlots
          ? ` Объектов шаблона, изменённых вручную и оставленных без замены: ${keptSlots}; проверьте, соответствуют ли они новым параметрам.`
          : '') +
        (staleSlots
          ? ` Вручную изменённых объектов прежней версии шаблона: ${staleSlots}. Новая раскладка их не заменяет — удалите лишние, если они повторяют новые стойки.`
          : '')
    } catch (cause) {
      templateError.value =
        cause instanceof TemplateBuildError
          ? cause.message
          : 'Не удалось собрать черновой шаблон. Проверьте параметры проекта.'
    }
  }

  async function pinCurrentSigns(): Promise<void> {
    if (!imported.value || editorDirty.value || localBusy.value) return
    const schemeAtStart = imported.value.scheme
    signPinMessage.value = ''
    try {
      const pinned = await PinProjectSigns(
        schemeAtStart,
        repository,
        () => imported.value?.scheme ?? null,
      )
      // The workflow's promise adds a delivery microtask; recheck before committing to the UI.
      if (imported.value?.scheme !== schemeAtStart)
        throw new Error('Проект изменился; повторите закрепление.')
      onProjectApplied(pinned)
      signPinMessage.value = `Закреплены версии ${usedSignCodes(pinned).length} кодов PNG. Сохраните проект.`
    } catch (cause) {
      signPinMessage.value = cause instanceof Error ? cause.message : 'Не удалось закрепить PNG.'
    }
  }

  return {
    templateMessage,
    templateError,
    signPinMessage,
    onDetailsApplied,
    buildDraftTemplate,
    pinCurrentSigns,
  }
}
