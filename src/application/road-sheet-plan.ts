import {
  applyRoadAutomation as apply,
  prepareRoadAutomation as prepare,
  type RoadPlan,
  type RoadChoices,
} from '../domain/road-automation'
import type { Scheme } from '../domain/model'
import type { NormativeRules } from '../domain/normative-rules'
import { projectDraftSheet } from '../domain/draft-sheet'
import { branchPackingGeometry } from '../domain/sheet-drawing'

const options = { signSizes: new Map(), catalogLabel: '', revisionLabel: '' }
function measure(scheme: Scheme) {
  return branchPackingGeometry(projectDraftSheet(scheme), options)
}
export function prepareRoadAutomation(scheme: Scheme, rules?: NormativeRules) {
  return prepare(measure, scheme, rules)
}
export function applyRoadAutomation(
  scheme: Scheme,
  plan: RoadPlan,
  choices?: RoadChoices,
  rules?: NormativeRules,
) {
  return apply(measure, scheme, plan, choices, rules)
}
