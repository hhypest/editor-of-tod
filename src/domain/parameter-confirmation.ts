import {
  PDD_OUTSIDE_SPEED_KEYS,
  WORK_TRAFFIC_KEYS,
  WARNING_RANGE_KEYS,
  PLATE_LIMIT_KEYS,
  type ParameterDefinition,
} from './normative-parameters.ts'
import type {
  ParameterValue,
  ParameterState,
  ParameterStatus,
  ParameterConfirmation,
} from './parameter-state.ts'
import type { ParameterBasis } from './decision-evidence-schema.ts'
import { evidenceFingerprint } from './evidence-fingerprint.ts'

/** Таблицы диапазонов по местоположению: обе строки обязательны. */
const RANGE_PARAMETERS: readonly string[] = ['gost-warning-distance', 'gost-speed-step-interval']

/** Проверка значения по описанию параметра; возвращает текст ошибки или null. */
export function valueProblem(
  definition: ParameterDefinition,
  value: ParameterValue,
): string | null {
  if (definition.type === 'number') {
    if (typeof value !== 'number') return 'Нужно число.'
    if (value < definition.min || value > definition.max)
      return `Допустимо от ${definition.min} до ${definition.max}.`
    return null
  }
  if (typeof value === 'number') return 'Нужна таблица значений.'
  if (
    definition.id === 'pdd-speed-outside-conditions' &&
    (Object.keys(value).length !== Object.keys(PDD_OUTSIDE_SPEED_KEYS).length ||
      Object.values(PDD_OUTSIDE_SPEED_KEYS).some((key) => !(key in value)))
  )
    return 'Сохраните все восемь условий п. 10.3 с исходными подписями строк.'
  if (definition.id === 'gost-work-traffic') {
    const keys = Object.values(WORK_TRAFFIC_KEYS)
    if (keys.some((key) => !/^\d{1,4}$/.test(value[key] ?? '') || Number(value[key]) <= 0))
      return 'Заполните все четыре условия таблицы Д.1 положительными числами; подписи строк должны сохраняться.'
    if (
      Number(value[WORK_TRAFFIC_KEYS.signsLength]) >
        Number(value[WORK_TRAFFIC_KEYS.alternateLength]) ||
      Number(value[WORK_TRAFFIC_KEYS.signsHourly]) >
        Number(value[WORK_TRAFFIC_KEYS.alternateHourly])
    )
      return 'Границы для знаков не должны превышать границы таблицы Д.1.'
  }
  // Без строки или с перевёрнутым диапазоном правило для местоположения не действует: проверка
  // молча пропускалась бы при параметре, показанном как подтверждённый.
  if (RANGE_PARAMETERS.includes(definition.id)) {
    for (const key of Object.values(WARNING_RANGE_KEYS)) {
      const parsed = parameterRange(value[key])
      if (!parsed || parsed[0] <= 0)
        return `Заполните строку «${key}» диапазоном от меньшего положительного числа к большему, например «50–100»; подписи строк должны сохраняться.`
    }
  }
  if (definition.id === 'gost-single-warning-distance') {
    const key = definition.requiredRows![0]!
    const parsed = parameterRange(value[key])
    if (!parsed || parsed[0] <= 0)
      return `Заполните строку «${key}» диапазоном от меньшего положительного числа к большему, например «10–15»; подпись строки должна сохраняться.`
  }
  if (
    definition.id === 'gost-plate-limit' &&
    Object.values(PLATE_LIMIT_KEYS).some((key) => !(key in value))
  )
    return 'Заполните обе строки п. 5.9.1; подписи строк должны сохраняться.'
  const missing = definition.requiredRows?.find((key) => !(key in value))
  if (missing !== undefined)
    return `Нет строки «${missing}»: заполните её; подписи строк должны сохраняться.`
  const rows = Object.entries(value)
  if (!rows.length) return 'Таблица пуста.'
  const bad = rows.find(([, cell]) => !definition.valuePattern.test(cell))
  return bad ? `Недопустимое значение «${bad[1]}» для «${bad[0]}».` : null
}

/** «150–300» → [150, 300]; неразборчивое значение — null. */
export function parameterRange(value: string | undefined): readonly [number, number] | null {
  const match = /^(\d+)\s*[–-]\s*(\d+)$/.exec(value?.trim() ?? '')
  if (!match) return null
  const low = Number(match[1])
  const high = Number(match[2])
  return low <= high ? [low, high] : null
}

/** A confirmation belongs to its original document and clause, including after a rule correction. */
export function confirmationMatchesDefinition(
  definition: ParameterDefinition,
  confirmation: ParameterConfirmation | null | undefined,
): boolean {
  if (!confirmation) return false
  const source = definition.source
  if (source.kind === 'decision')
    return confirmation.documentId === null && confirmation.clause === ''
  const clause = source.kind === 'table' ? source.clause : `п. ${source.clause}`
  return (
    confirmation.documentId !== null &&
    confirmation.clause === clause &&
    (confirmation.documentLabel === source.documentCode ||
      confirmation.documentLabel.startsWith(`${source.documentCode}-`))
  )
}

/**
 * Подтверждение действует: относится к документу и пункту параметра и его значение проходит
 * текущую проверку (`valueProblem`). Расчёты и показ значения «в действии» следуют одному правилу:
 * недействующее подтверждение заменяется значением прототипа целиком.
 */
export function confirmationInForce(
  definition: ParameterDefinition,
  confirmation: ParameterConfirmation | null | undefined,
): confirmation is ParameterConfirmation {
  return (
    confirmationMatchesDefinition(definition, confirmation) &&
    valueProblem(definition, confirmation!.value) === null
  )
}

/** Значение, которым пользуются расчёты: действующее подтверждение или значение прототипа. */
export function valueInForce(
  definition: ParameterDefinition,
  confirmation: ParameterConfirmation | null | undefined,
): ParameterValue | null {
  return confirmationInForce(definition, confirmation) ? confirmation.value : definition.fallback
}

function sourceLabel(definition: ParameterDefinition, documentLabel?: string): string {
  const source = definition.source
  if (source.kind === 'decision') return source.label ?? 'решение составителя'
  const place = source.kind === 'table' ? source.clause : `п. ${source.clause}`
  return `${documentLabel ?? source.documentCode}, ${place}`
}

/** Статус записи для выбранной редакции. Фрагмент уже учитывает связанные изменения. */
export function confirmationStatus(
  definition: ParameterDefinition,
  confirmation: ParameterConfirmation | null,
  current: { id: number; fragment: string; hasQuote: boolean } | null,
): ParameterStatus {
  if (definition.source.kind !== 'decision' && !current) return { kind: 'no-document' }
  if (!confirmation) return { kind: 'unconfirmed' }
  const problem = valueProblem(definition, confirmation.value)
  if (problem) return { kind: 'invalid', problem }
  if (!current) return { kind: 'confirmed' }
  if (!confirmationMatchesDefinition(definition, confirmation))
    return { kind: 'changed', previous: `${confirmation.documentLabel}, ${confirmation.clause}` }
  if (confirmation.documentId === current.id && confirmation.fragment === current.fragment)
    return { kind: 'confirmed' }
  const same =
    confirmation.documentId !== current.id &&
    current.hasQuote &&
    confirmation.fragment !== '' &&
    confirmation.fragment === current.fragment
  return { kind: same ? 'same-text' : 'changed', previous: confirmation.documentLabel }
}

/**
 * Отпечаток основания параметра в записанном решении. Подпись источника `source` входит в него
 * по историческим причинам; при сравнении записей подставляется подпись из самой записи, чтобы
 * переименование источника в новой версии программы не делало запись устаревшей (issue #99).
 */
export function parameterBasisFingerprint(
  evidence: string,
  amendments: readonly unknown[],
  value: ParameterValue | null,
  source: string,
  confirmed: boolean,
): string {
  return evidenceFingerprint([evidence, amendments, value, source, confirmed])
}

/** Значение для расчёта и историческое основание для проверки листа. */
export function resolveParameter(
  definition: ParameterDefinition,
  state: ParameterState | undefined,
) {
  const confirmation = state?.confirmation
  const active = confirmationInForce(definition, confirmation) ? confirmation : null
  const value = active ? active.value : definition.fallback
  const confirmed = Boolean(active && state?.status.kind === 'confirmed')
  const evidence =
    state && (state.document || state.confirmation || state.amendments.length)
      ? JSON.stringify([
          state.status.kind,
          state.document,
          state.amendments,
          state.confirmation?.id ?? null,
          state.confirmation?.fragment ?? null,
          state.confirmation?.note ?? null,
          state.confirmation?.confirmedBy ?? null,
          state.confirmation?.confirmedAt ?? null,
          ...(state.sourceFingerprint ? [state.sourceFingerprint] : []),
        ])
      : ''

  const source = sourceLabel(definition, active?.documentLabel || state?.document?.label)
  const document =
    active && active.documentId !== state?.document?.id
      ? state?.confirmationDocument
      : state?.document
  const basis: ParameterBasis = {
    id: definition.id,
    title: definition.title,
    source,
    value: JSON.parse(JSON.stringify(value)),
    confirmed,
    document: document ? { ...document } : null,
    currentDocument: state?.document ? { ...state.document } : null,
    amendments: (state?.amendmentDocuments ?? []).map((item) => ({ ...item })),
    confirmation: active
      ? {
          id: active.id,
          documentLabel: active.documentLabel,
          clause: active.clause,
          confirmedAt: active.confirmedAt,
        }
      : null,
    fingerprint: parameterBasisFingerprint(
      evidence,
      state?.amendmentDocuments ?? [],
      value,
      source,
      confirmed,
    ),
  }
  return { value, evidence, basis }
}
