import type { Scheme } from '../domain/model'
import type { NormativeRules } from '../domain/normative-parameters'
import { autoRebuildTemplate } from '../domain/template-rebuild'

/** Prepare a single history entry for the edited fields and any rebuilt placements. */
export function prepareTemplateEdit(
  previous: Scheme,
  edited: Scheme,
  rules: NormativeRules,
  selectedPlacementId: number | null,
) {
  const result = autoRebuildTemplate(previous, edited, rules)
  const scheme = result.kind === 'rebuilt' ? result.scheme : edited
  return {
    scheme,
    clearSelection:
      result.kind === 'rebuilt' &&
      !scheme.placements.some((placement) => placement.id === selectedPlacementId),
    message: result.kind === 'rebuilt' ? result.message : '',
    error: result.kind === 'failed' ? result.message : '',
  }
}
