import { roadNotesBasis } from './road-notes'
import { schemeSchema } from './project-schema'
import type { Scheme, WorkZone } from './model'
import {
  changeApproachSpeed,
  resetToNormative,
  switchLocation,
  type DefaultsFields,
  type DistanceField,
  type SchemeLocation,
} from './normative-defaults'
import { PROTOTYPE_RULES, type NormativeRules } from './normative-parameters'
import { PHONE_PLACEHOLDER, phoneComplete } from './title-block'
import { selectTemplateByWorkFront } from './registry'
import { frontLimit, partialB34Allowed, solidB34Problem } from './work-conditions'

type WorkZoneDraft = {
  taperMetres: string
  bufferMetres: string
  workMetres: string
  labels: WorkZone['labels']
}

export type SchemeDetailsDraft = {
  /** Неприменённое явное действие; не входит в сохранённый проект. */
  roadNotesText?: string
  roadNotesReviewed?: boolean
  pu66FrontRequested?: boolean
  decisionEvidence?: Scheme['decisionEvidence']
  decisionNotes?: { speed: string; regulation: string }
  parameters: {
    speedConditions?: Scheme['parameters']['speedConditions']
    locationText: string
    directions: Scheme['parameters']['directions']
    signDistancesMetres: Record<keyof Scheme['parameters']['signDistancesMetres'], string>
    speedStagesKmh: [string, string, string]
    yellowTemporarySigns: boolean
    location: Scheme['parameters']['location']
    signSize: Scheme['parameters']['signSize']
    approachSpeedKmh: string
    lastSettlement: Scheme['parameters']['lastSettlement']
    frontStyle: Scheme['parameters']['frontStyle']
    frontFromPu66: boolean
    regulation: Scheme['parameters']['regulation']
    workConditions: Omit<
      Scheme['parameters']['workConditions'],
      'durationHours' | 'sectionMetres'
    > & { durationHours: string; sectionMetres: string }
    workZones: { b33: WorkZoneDraft | null; b34: WorkZoneDraft | null }
  }
  titleBlock: Scheme['titleBlock']
}

export class SchemeEditError extends Error {
  readonly field?: string
  constructor(message: string, field?: string) {
    super(message)
    this.name = 'SchemeEditError'
    this.field = field
  }
}

function zoneDraft(zone: WorkZone): WorkZoneDraft {
  return {
    taperMetres: String(zone.taperMetres),
    bufferMetres: String(zone.bufferMetres),
    workMetres: String(zone.workMetres),
    labels: { ...zone.labels },
  }
}

function cloneTitleBlock(title: Scheme['titleBlock']): Scheme['titleBlock'] {
  return {
    developer: { ...title.developer },
    work: { ...title.work },
    responsible: title.responsible.map((person) => ({
      ...person,
    })) as Scheme['titleBlock']['responsible'],
    approver: { ...title.approver },
    agreement: { ...title.agreement },
  }
}

export function createSchemeDetailsDraft(scheme: Scheme): SchemeDetailsDraft {
  const { parameters } = scheme
  return {
    roadNotesText: scheme.roadLayout.notes?.text ?? '',
    decisionEvidence: JSON.parse(JSON.stringify(scheme.decisionEvidence)),
    decisionNotes: {
      speed: scheme.decisionEvidence.speed?.note ?? '',
      regulation: scheme.decisionEvidence.regulation?.note ?? '',
    },
    parameters: {
      speedConditions: { ...parameters.speedConditions },
      locationText: parameters.locationText,
      directions: { ...parameters.directions },
      signDistancesMetres: {
        d300: parameters.signDistancesMetres.d300?.toString() ?? '',
        d250: parameters.signDistancesMetres.d250?.toString() ?? '',
        d150: parameters.signDistancesMetres.d150?.toString() ?? '',
        d50: parameters.signDistancesMetres.d50?.toString() ?? '',
        n100: parameters.signDistancesMetres.n100?.toString() ?? '',
        n50: parameters.signDistancesMetres.n50?.toString() ?? '',
      },
      location: parameters.location,
      signSize: parameters.signSize,
      approachSpeedKmh: parameters.approachSpeedKmh?.toString() ?? '',
      lastSettlement: parameters.lastSettlement,
      frontStyle: parameters.frontStyle,
      frontFromPu66: parameters.frontFromPu66,
      regulation: { ...parameters.regulation },
      workConditions: {
        ...parameters.workConditions,
        durationHours: parameters.workConditions.durationHours?.toString() ?? '',
        sectionMetres: parameters.workConditions.sectionMetres?.toString() ?? '',
      },
      speedStagesKmh: [
        String(parameters.speedStagesKmh[0]),
        String(parameters.speedStagesKmh[1]),
        String(parameters.speedStagesKmh[2]),
      ],
      yellowTemporarySigns: parameters.yellowTemporarySigns,
      workZones: {
        b33: parameters.workZones.b33 ? zoneDraft(parameters.workZones.b33) : null,
        b34: parameters.workZones.b34 ? zoneDraft(parameters.workZones.b34) : null,
      },
    },
    titleBlock: cloneTitleBlock(scheme.titleBlock),
  }
}

function metres(value: string, field: string, optional = false, path?: string): number | null {
  const normalized = value.trim().replace(',', '.')
  if (optional && normalized === '') return null
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) {
    throw new SchemeEditError(
      `Поле «${field}»: укажите ${optional ? 'неотрицательное число или оставьте пустым' : 'положительное число'}.`,
      path,
    )
  }
  const number = Number(normalized)
  if (!Number.isFinite(number) || (!optional && number <= 0)) {
    throw new SchemeEditError(
      `Поле «${field}»: значение должно быть ${optional ? 'конечным неотрицательным' : 'конечным положительным'} числом.`,
      path,
    )
  }
  return number
}

function requiredMetres(value: string, field: string, path?: string): number {
  const parsed = metres(value, field, false, path)
  if (parsed === null) throw new SchemeEditError(`Поле «${field}» обязательно.`)
  return parsed
}

function positiveOrEmpty(value: string, field: string, path?: string): number | null {
  if (!value.trim()) return null
  return requiredMetres(value, field, path)
}

/** Число из поля формы; пустое или неразборчивое — null. */
function draftValue(value: string): number | null {
  const input = value.trim().replace(',', '.')
  return /^\d+(?:\.\d+)?$/.test(input) ? Number(input) : null
}

const distanceKeys = ['d300', 'd250', 'd150', 'd50', 'n100', 'n50'] as const

/** Значения формы в числах для сравнения с нормативными; неразборчивая ступень — NaN. */
export function draftDefaultsFields(draft: SchemeDetailsDraft): DefaultsFields {
  const { parameters } = draft
  return {
    location: parameters.location,
    approachSpeedKmh: draftValue(parameters.approachSpeedKmh),
    signDistancesMetres: Object.fromEntries(
      distanceKeys.map((key) => [key, draftValue(parameters.signDistancesMetres[key])]),
    ) as Record<DistanceField, number | null>,
    signSize: parameters.signSize,
    speedStagesKmh: parameters.speedStagesKmh.map((value) => draftValue(value) ?? Number.NaN) as [
      number,
      number,
      number,
    ],
  }
}

/** Переносит в форму только изменившиеся значения, чтобы не стирать ввод вида «50,0». */
function writeDefaults(draft: SchemeDetailsDraft, before: DefaultsFields, after: DefaultsFields) {
  const { parameters } = draft
  parameters.location = after.location
  parameters.signSize = after.signSize
  if (after.approachSpeedKmh !== before.approachSpeedKmh)
    parameters.approachSpeedKmh = after.approachSpeedKmh?.toString() ?? ''
  for (const key of distanceKeys) {
    const value = after.signDistancesMetres[key]
    if (value !== before.signDistancesMetres[key])
      parameters.signDistancesMetres[key] = value?.toString() ?? ''
  }
  after.speedStagesKmh.forEach((value, index) => {
    if (!Object.is(value, before.speedStagesKmh[index]))
      parameters.speedStagesKmh[index] = Number.isNaN(value) ? '' : String(value)
  })
}

/** Смена местоположения в форме: см. {@link switchLocation}. */
export function changeDraftLocation(
  draft: SchemeDetailsDraft,
  previous: Scheme['parameters']['location'],
  rules: NormativeRules,
): void {
  const to = draft.parameters.location
  if (to === 'auto' || to === previous) return
  const before = { ...draftDefaultsFields(draft), location: previous }
  writeDefaults(draft, before, switchLocation(before, to as SchemeLocation, rules))
}

/** Смена разрешённой скорости в форме: см. {@link changeApproachSpeed}. */
export function changeDraftApproach(
  draft: SchemeDetailsDraft,
  previous: string,
  rules: NormativeRules,
): void {
  const current = draftDefaultsFields(draft)
  const before = { ...current, approachSpeedKmh: draftValue(previous) }
  const after = changeApproachSpeed(before, current.approachSpeedKmh, rules)
  writeDefaults(draft, current, after)
}

/** «Вернуть нормативные значения» в форме. */
export function resetDraftToNormative(draft: SchemeDetailsDraft, rules: NormativeRules): void {
  const before = draftDefaultsFields(draft)
  writeDefaults(draft, before, resetToNormative(before, rules))
}

function parseZone(zone: WorkZoneDraft | null, code: 'b33' | 'b34'): WorkZone | null {
  if (!zone) return null
  const name = code === 'b33' ? 'Б.33' : 'Б.34'
  return {
    taperMetres: requiredMetres(
      zone.taperMetres,
      `${name}: отвод`,
      `parameters.workZones.${code}.taperMetres`,
    ),
    bufferMetres: requiredMetres(
      zone.bufferMetres,
      `${name}: буфер`,
      `parameters.workZones.${code}.bufferMetres`,
    ),
    workMetres: requiredMetres(
      zone.workMetres,
      `${name}: фронт работ`,
      `parameters.workZones.${code}.workMetres`,
    ),
    labels: { ...zone.labels },
  }
}

export function applySchemeDetails(
  scheme: Scheme,
  draft: SchemeDetailsDraft,
  rules: NormativeRules = PROTOTYPE_RULES,
): Scheme {
  const { parameters } = draft
  draft.titleBlock.responsible.forEach((person, index) => {
    if (person.phone.trim() && !phoneComplete(person.phone.trim())) {
      throw new SchemeEditError(
        `Телефон ответственного № ${index + 1}: введите номер полностью в виде ${PHONE_PLACEHOLDER} или очистите поле.`,
        `titleBlock.responsible.${index}.phone`,
      )
    }
  })
  const candidate = {
    ...scheme,
    decisionEvidence: draft.decisionEvidence ?? scheme.decisionEvidence,
    parameters: {
      ...scheme.parameters,
      speedConditions: parameters.speedConditions ?? scheme.parameters.speedConditions,
      locationText: parameters.locationText,
      directions: { ...parameters.directions },
      signDistancesMetres: {
        d300: metres(
          parameters.signDistancesMetres.d300,
          'd300',
          true,
          'parameters.signDistancesMetres.d300',
        ),
        d250: metres(
          parameters.signDistancesMetres.d250,
          'd250',
          true,
          'parameters.signDistancesMetres.d250',
        ),
        d150: metres(
          parameters.signDistancesMetres.d150,
          'd150',
          true,
          'parameters.signDistancesMetres.d150',
        ),
        d50: metres(
          parameters.signDistancesMetres.d50,
          'd50',
          true,
          'parameters.signDistancesMetres.d50',
        ),
        n100: metres(
          parameters.signDistancesMetres.n100,
          'n100',
          true,
          'parameters.signDistancesMetres.n100',
        ),
        n50: metres(
          parameters.signDistancesMetres.n50,
          'n50',
          true,
          'parameters.signDistancesMetres.n50',
        ),
      },
      location: parameters.location,
      signSize: parameters.signSize,
      approachSpeedKmh: positiveOrEmpty(
        parameters.approachSpeedKmh,
        'разрешённая скорость на подходе',
        'parameters.approachSpeedKmh',
      ),
      lastSettlement: parameters.lastSettlement,
      frontStyle: parameters.frontStyle,
      frontFromPu66: parameters.frontFromPu66,
      regulation: { ...parameters.regulation },
      workConditions: {
        ...parameters.workConditions,
        durationHours: positiveOrEmpty(
          parameters.workConditions.durationHours,
          'продолжительность работ',
          'parameters.workConditions.durationHours',
        ),
        sectionMetres: positiveOrEmpty(
          parameters.workConditions.sectionMetres,
          'участок между устройствами',
          'parameters.workConditions.sectionMetres',
        ),
      },
      speedStagesKmh: [
        requiredMetres(
          parameters.speedStagesKmh[0],
          'первая ступень скорости',
          'parameters.speedStagesKmh.0',
        ),
        requiredMetres(
          parameters.speedStagesKmh[1],
          'вторая ступень скорости',
          'parameters.speedStagesKmh.1',
        ),
        requiredMetres(
          parameters.speedStagesKmh[2],
          'третья ступень скорости',
          'parameters.speedStagesKmh.2',
        ),
      ] as [number, number, number],
      yellowTemporarySigns: parameters.yellowTemporarySigns,
      workZones: {
        b33: parseZone(parameters.workZones.b33, 'b33'),
        b34: parseZone(parameters.workZones.b34, 'b34'),
      },
    },
    titleBlock: {
      ...cloneTitleBlock(draft.titleBlock),
      responsible: draft.titleBlock.responsible.map((person) => ({
        ...person,
        phone: person.phone.trim(),
      })) as Scheme['titleBlock']['responsible'],
    },
  }
  const zone = candidate.parameters.workZones[scheme.template.code]
  const previousFront = scheme.parameters.workZones[scheme.template.code]?.workMetres
  // Прежний проект открывается без подмены; продолжить правки можно после исправления фронта.
  if (zone && zone.workMetres > rules.frontLimitMetres)
    throw new SchemeEditError(
      `Фронт ${zone.workMetres} м превышает наибольший фронт работ на переезде ${rules.frontLimitMetres} м (${rules.sources['project-front-limit']}).`,
      `parameters.workZones.${scheme.template.code}.workMetres`,
    )
  const maximum = frontLimit(scheme)
  if (zone && maximum !== null && maximum > 0 && zone.workMetres > maximum)
    throw new SchemeEditError(
      `Фронт ${zone.workMetres} м превышает длину ${maximum} м из п. 8 ПУ-66. Отгон и буфер вводятся отдельно.`,
      `parameters.workZones.${scheme.template.code}.workMetres`,
    )
  // Вариант выбирается заново при изменении фронта или явной подстановке п. 8. Проект, вариант которого
  // расходится с действующим порогом (например, сохранённый при прежнем правиле), открывается
  // как есть; сменить вариант можно явно — switchTemplateToRule.
  if (
    zone &&
    (zone.workMetres !== previousFront || (draft.pu66FrontRequested && parameters.frontFromPu66))
  ) {
    const { code } = selectTemplateByWorkFront(zone.workMetres, rules)
    if (code !== scheme.template.code) moveZoneToTemplate(candidate, code, zone)
    if (code === 'b33') candidate.parameters.frontStyle = 'solid'
    if (draft.pu66FrontRequested && parameters.frontFromPu66)
      candidate.parameters.frontStyle = 'solid'
  }
  // Ручная правка размера снимает происхождение даже при обращении вне формы Vue.
  if (
    zone &&
    zone.workMetres !== previousFront &&
    (!parameters.frontFromPu66 || zone.workMetres !== maximum)
  )
    candidate.parameters.frontFromPu66 = false
  const solidProblem = solidB34Problem(candidate, rules)
  if (solidProblem) throw new SchemeEditError(solidProblem, 'parameters.frontStyle')
  if (draft.roadNotesText !== undefined) {
    const text = draft.roadNotesText.trim()
    candidate.roadLayout = {
      ...candidate.roadLayout,
      notes: text
        ? {
            text,
            basis:
              text === scheme.roadLayout.notes?.text && !draft.roadNotesReviewed
                ? scheme.roadLayout.notes!.basis
                : roadNotesBasis(candidate),
          }
        : undefined,
    }
  }
  if (candidate.roadLayout.notes === undefined) delete candidate.roadLayout.notes
  const checked = schemeSchema.safeParse(candidate)
  if (!checked.success) {
    const issue = checked.error.issues[0]
    throw new SchemeEditError(
      `Поле «${issue?.path.join('.') || 'проект'}» не прошло проверку: ${issue?.message || 'недопустимое значение'}.`,
      issue?.path.join('.'),
    )
  }
  return checked.data
}

function moveZoneToTemplate(
  candidate: Pick<Scheme, 'template' | 'reviewMarks'> & {
    parameters: { workZones: Scheme['parameters']['workZones'] }
  },
  code: 'b33' | 'b34',
  zone: WorkZone,
): void {
  candidate.template = { ...candidate.template, code, reviewStatus: 'not-verified' }
  candidate.parameters.workZones = {
    b33: code === 'b33' ? zone : null,
    b34: code === 'b34' ? zone : null,
  }
  // Keep hand placed objects, but invalidate all earlier manual acceptance after the switch.
  candidate.reviewMarks = {}
}

/** Вариант по действующему порогу, если он расходится с выбранным; иначе null. */
export function templateByRule(scheme: Scheme, rules: NormativeRules): 'b33' | 'b34' | null {
  const zone = scheme.parameters.workZones[scheme.template.code]
  if (!zone || !(zone.workMetres > 0)) return null
  if (
    scheme.template.code === 'b34' &&
    scheme.parameters.frontStyle === 'part' &&
    partialB34Allowed(scheme, rules)
  )
    return null
  const { code } = selectTemplateByWorkFront(zone.workMetres, rules)
  return code === scheme.template.code ? null : code
}

/**
 * Явная смена варианта по действующему порогу. Объекты сохраняются (шаблон пересобирается
 * отдельно на этапе 3), отметки ручной проверки снимаются.
 */
export function switchTemplateToRule(scheme: Scheme, rules: NormativeRules): Scheme {
  const code = templateByRule(scheme, rules)
  const zone = scheme.parameters.workZones[scheme.template.code]
  if (!code || !zone) return scheme
  const candidate = JSON.parse(JSON.stringify(scheme)) as Scheme
  moveZoneToTemplate(candidate, code, { ...zone, labels: { ...zone.labels } })
  if (code === 'b33') candidate.parameters.frontStyle = 'solid'
  return schemeSchema.parse(candidate)
}

/** Явное исключение #103: Б.34 с частичным фронтом свыше порога, до предела переезда. */
export function switchToPartialB34(scheme: Scheme, rules: NormativeRules): Scheme {
  if (scheme.template.code !== 'b33' || !partialB34Allowed(scheme, rules)) return scheme
  const zone = scheme.parameters.workZones.b33!
  const candidate = JSON.parse(JSON.stringify(scheme)) as Scheme
  moveZoneToTemplate(candidate, 'b34', { ...zone, labels: { ...zone.labels } })
  candidate.parameters.frontStyle = 'part'
  return schemeSchema.parse(candidate)
}

export function switchToSolidB33(scheme: Scheme, rules: NormativeRules): Scheme {
  if (scheme.template.code !== 'b34' || !partialB34Allowed(scheme, rules)) return scheme
  const zone = scheme.parameters.workZones.b34!
  const candidate = JSON.parse(JSON.stringify(scheme)) as Scheme
  moveZoneToTemplate(candidate, 'b33', { ...zone, labels: { ...zone.labels } })
  candidate.parameters.frontStyle = 'solid'
  return schemeSchema.parse(candidate)
}
