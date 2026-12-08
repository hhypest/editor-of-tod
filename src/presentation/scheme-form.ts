import { templateByRule, type SchemeDetailsDraft } from '../domain/edit-details'
import type { Scheme } from '../domain/model'
import type { NormativeRules } from '../domain/normative-parameters'
import { selectTemplateByWorkFront, templateLabel } from '../domain/registry'
import { adviseRegulation } from '../domain/regulation-advice'
import { partialB34Allowed } from '../domain/work-conditions'
import { workSectionMetres } from '../domain/work-traffic'

export function draftNumber(value: string | undefined): number | null {
  const input = (value ?? '').trim().replace(',', '.')
  return /^\d+(?:\.\d+)?$/.test(input) ? Number(input) : null
}

/** The draft drives the preview; variant-switch commands operate on applied project data. */
export function workFrontView(
  scheme: Scheme,
  zones: SchemeDetailsDraft['parameters']['workZones'],
  rules: NormativeRules,
) {
  const code = scheme.template.code
  const metres = draftNumber(zones[code]?.workMetres)
  const partialAllowed = partialB34Allowed(scheme, rules)
  return {
    preview:
      metres !== null && metres > 0
        ? templateLabel(selectTemplateByWorkFront(metres, rules).code)
        : 'не определён',
    ruleTemplate: templateByRule(scheme, rules),
    canSwitchToPartial: code === 'b33' && partialAllowed,
    canSwitchToSolid: code === 'b34' && scheme.parameters.frontStyle === 'part' && partialAllowed,
    solidFrontDisabled: code === 'b34' && (metres ?? 0) > rules.b34MaxFrontMetres,
  }
}

export function regulationPreview(
  scheme: Scheme,
  draft: SchemeDetailsDraft,
  rules: NormativeRules,
) {
  const { regulation, speedStagesKmh, workZones } = draft.parameters
  const zone = workZones[scheme.template.code]
  const taperMetres = draftNumber(zone?.taperMetres)
  const bufferMetres = draftNumber(zone?.bufferMetres)
  const frontMetres = draftNumber(zone?.workMetres)
  const conditions = draft.parameters.workConditions
  const workConditions = {
    ...conditions,
    durationHours: draftNumber(conditions.durationHours),
    sectionMetres: draftNumber(conditions.sectionMetres),
  }
  return adviseRegulation(
    {
      variant:
        !draft.pu66FrontRequested &&
        frontMetres === scheme.parameters.workZones[scheme.template.code]?.workMetres
          ? scheme.template.code
          : undefined,
      hourly: regulation.hourly,
      limitedVisibility: regulation.vis,
      straight: regulation.straight,
      zoneSpeedKmh: draftNumber(speedStagesKmh[2]),
      taperMetres,
      frontMetres,
      sectionMetres:
        workConditions.sectionMetres ??
        (taperMetres !== null && bufferMetres !== null && frontMetres !== null
          ? workSectionMetres({ taperMetres, bufferMetres, workMetres: frontMetres })
          : null),
      workConditions,
    },
    rules,
  )
}
