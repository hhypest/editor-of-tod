import { computed, ref, watch, type Ref } from 'vue'
import type { Scheme } from '../domain/model'
import type { SchemeDetailsDraft } from '../domain/edit-details'
import type { NormativeRules } from '../domain/normative-parameters'
import { taperSuggestion } from '../domain/taper-suggestion'
import { decimalComma } from '../domain/number-format'
import { draftNumber } from '../presentation/scheme-form'

/** One reversible suggestion on the current form draft, including when the user changes stage. */
export function useTaperSuggestion(
  props: { readonly scheme: Scheme; readonly locked?: boolean },
  draft: Readonly<Ref<SchemeDetailsDraft>>,
  normativeRules: Readonly<Ref<NormativeRules>>,
  edited: (message?: string) => void,
) {
  /** Отвод Б.34 до подстановки предложения: «Вернуть» восстанавливает его, пока поле не правили. */
  const taperUndo = ref<{ previous: string; applied: string } | null>(null)

  /** Предложение отвода Б.34 по выбранному в форме способу пропуска (issue #104). */
  const taperOffer = computed(() =>
    taperSuggestion(
      {
        template: props.scheme.template.code,
        mode: draft.value.parameters.regulation.mode,
        taperMetres: draftNumber(draft.value.parameters.workZones.b34?.taperMetres),
      },
      normativeRules.value,
    ),
  )
  let justApplied = false
  function applyTaperOffer(): void {
    const zone = draft.value.parameters.workZones.b34
    if (props.locked || !zone || !taperOffer.value) return
    const applied = String(taperOffer.value.metres)
    taperUndo.value = { previous: zone.taperMetres, applied }
    zone.taperMetres = applied
    justApplied = true
    edited(`Отвод Б.34: подставлено ${decimalComma(applied)} м.`)
  }
  function undoTaperOffer(): void {
    const zone = draft.value.parameters.workZones.b34
    if (props.locked || !zone || !taperUndo.value) return
    zone.taperMetres = taperUndo.value.previous
    taperUndo.value = null
    edited()
  }
  /**
   * Черновик заменён целиком («Отменить ввод», применённые правки, восстановление копии): прежнее
   * значение поля относится к выброшенному вводу, «Вернуть» его не возвращает.
   */
  watch(draft, () => {
    if (!justApplied) taperUndo.value = null
    justApplied = false
  })
  /** Ручная правка поля после подстановки делает «Вернуть» неактуальным. */
  watch(
    () => draft.value.parameters.workZones.b34?.taperMetres,
    (value) => {
      if (taperUndo.value && value !== taperUndo.value.applied) taperUndo.value = null
    },
  )

  return { taperOffer, taperUndo, applyTaperOffer, undoTaperOffer }
}
