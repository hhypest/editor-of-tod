import type { ParameterBasis } from './decision-evidence-schema.ts'
import type { ParameterState, ParameterValue } from './parameter-state.ts'
import {
  parameterDefinitions,
  PDD_OUTSIDE_SPEED_KEYS,
  WORK_TRAFFIC_KEYS,
  WARNING_RANGE_KEYS,
  PLATE_LIMIT_KEYS,
  OUTSIDE_DISTANCE_KEYS,
  SETTLEMENT_DISTANCE_KEYS,
} from './normative-parameters.ts'
import { resolveParameter, parameterRange } from './parameter-confirmation.ts'

/** Значения, которыми пользуются расчёты, и их происхождение. */
export type NormativeRules = {
  shortTermHours: number
  signsHourly: number
  workTraffic: Readonly<{
    signsLength: number
    signsHourly: number
    alternateLength: number
    alternateHourly: number
  }>
  signsLengthMetres: number
  alternateHourly: number
  signsTaperMetres: number
  /** Отвод на рисунке Б.34 при регулировщиках (значение по умолчанию). */
  b34TaperMetres: number
  regulatorDistance: Readonly<Record<number, number>>
  speedStepKmh: number
  /** Диапазон расстояния между последовательными знаками 3.24; null — значение не разобрано. */
  speedStepInterval: Readonly<{
    in: readonly [number, number] | null
    out: readonly [number, number] | null
  }>
  /** Наибольшее число табличек под одним знаком: общее и для временного знака вне нас. пункта. */
  plateLimit: Readonly<{ general: number; temporaryOutside: number }>
  typesize: Readonly<Record<string, string>>
  /** Разрешённая скорость по умолчанию на подходе: в населённом пункте и вне его. */
  allowedSpeedKmh: Readonly<{ in: number; out: number }>
  pddSpeedLimits: Readonly<{
    outside: Readonly<Record<keyof typeof PDD_OUTSIDE_SPEED_KEYS, number>>
    residential: number
    towing: number
  }>
  /** Действующая по датам библиотеки редакция, независимо от подтверждения числовых параметров. */
  pddDocument: ParameterState['document']
  /** Скорость в зоне работ по умолчанию (последняя ступень 3.24). */
  zoneSpeedKmh: number
  /** Расстояния от стоек до начала работ по умолчанию. */
  signDistances: Readonly<{
    d300: number
    d250: number
    d150: number
    d50: number
    n100: number
    n50: number
  }>
  /** Диапазон расстояния до предупреждающего знака; null — значение таблицы не разобрано. */
  warningDistance: Readonly<{
    in: readonly [number, number] | null
    out: readonly [number, number] | null
  }>
  /** Особый случай одиночного знака 1.25 по п. 5.2.27; null — диапазон не разобран. */
  singleWarningDistance: readonly [number, number] | null
  /** Подтверждаемый порог применимости особого случая п. 5.2.27, км/ч. */
  singleWarningMaxSpeedKmh: number
  peakHourShare: number | null
  /** Наибольший фронт для Б.34 включительно; больше — Б.33 (ОДМ, рис. Б.33/Б.34; граница — решение проекта). */
  b34MaxFrontMetres: number
  /** Наибольший фронт работ на переезде (ОДМ, рис. Б.33/Б.34); отгон и буфер не входят. */
  frontLimitMetres: number
  /** Параметр подтверждён для действующей редакции. */
  confirmed: Readonly<Record<string, boolean>>
  /** Основание ручной проверки: редакция, изменения и конкретная запись подтверждения. */
  evidence: Readonly<Record<string, string>>
  /** Ссылка для текста подсказок: «ОДМ 218.6.019-2016, п. 6.4.4». */
  sources: Readonly<Record<string, string>>
  /** Исторические значения и метаданные источников; без текста PDF и персональных данных. */
  parameterBasis: Readonly<Record<string, ParameterBasis>>
}

/**
 * Правила из состояния параметров. Действует последнее подтверждённое значение; без него —
 * значение прототипа. `confirmed` истинно только для подтверждения по действующей редакции.
 */
export function rulesFrom(states: readonly ParameterState[] = []): NormativeRules {
  const byId = new Map(states.map((state) => [state.id, state]))
  const values: Record<string, ParameterValue | null> = {}
  const confirmed: Record<string, boolean> = {}
  const sources: Record<string, string> = {}
  const evidence: Record<string, string> = {}
  const parameterBasis: Record<string, ParameterBasis> = {}
  for (const definition of parameterDefinitions) {
    const resolved = resolveParameter(definition, byId.get(definition.id))
    values[definition.id] = resolved.value
    confirmed[definition.id] = resolved.basis.confirmed
    sources[definition.id] = resolved.basis.source
    evidence[definition.id] = resolved.evidence
    parameterBasis[definition.id] = resolved.basis
  }
  const number = (id: string) => values[id] as number
  const table = (id: string) => values[id] as Record<string, string>
  /**
   * Строки таблицы по известным подписям. Подписи — обязательные строки параметра: таблица без
   * них не проходит `valueProblem` и выше заменена значением прототипа целиком.
   */
  const tableNumbers = <K extends string>(id: string, keys: Readonly<Record<K, string>>) => {
    const rows = table(id)
    return Object.fromEntries(
      (Object.entries(keys) as Array<[K, string]>).map(([field, key]) => {
        const cell = rows[key]
        if (cell === undefined) throw new Error(`Нет строки «${key}» параметра ${id}.`)
        return [field, Number(cell)]
      }),
    ) as Record<K, number>
  }
  return {
    shortTermHours: number('gost-short-term-hours'),
    signsHourly: number('odm-signs-hourly'),
    workTraffic: tableNumbers('gost-work-traffic', WORK_TRAFFIC_KEYS),
    signsLengthMetres: number('odm-signs-length'),
    alternateHourly: number('odm-alternate-hourly'),
    signsTaperMetres: number('odm-signs-taper'),
    b34TaperMetres: number('odm-b34-taper'),
    regulatorDistance: Object.fromEntries(
      Object.entries(table('odm-regulator-distance')).map(([speed, metres]) => [
        Number(speed),
        Number(metres),
      ]),
    ),
    speedStepKmh: number('gost-speed-step'),
    speedStepInterval: {
      in: parameterRange(table('gost-speed-step-interval')[WARNING_RANGE_KEYS.in]),
      out: parameterRange(table('gost-speed-step-interval')[WARNING_RANGE_KEYS.out]),
    },
    plateLimit: tableNumbers('gost-plate-limit', PLATE_LIMIT_KEYS),
    typesize: table('gost-sign-typesize'),
    allowedSpeedKmh: { in: number('pdd-speed-settlement'), out: number('pdd-speed-outside') },
    pddSpeedLimits: {
      outside: {
        ...tableNumbers('pdd-speed-outside-conditions', PDD_OUTSIDE_SPEED_KEYS),
        // Строка оставлена для совместимости подтверждений; рабочее значение едино.
        lightOrdinary: number('pdd-speed-outside'),
      },
      residential: number('pdd-speed-residential'),
      towing: number('pdd-speed-towing'),
    },
    pddDocument:
      states.find((state) => state.id.startsWith('pdd-') && state.document)?.document ?? null,
    zoneSpeedKmh: number('odm-zone-speed'),
    signDistances: {
      ...tableNumbers('odm-sign-distances-outside', OUTSIDE_DISTANCE_KEYS),
      ...tableNumbers('gost-sign-distances-settlement', SETTLEMENT_DISTANCE_KEYS),
    },
    warningDistance: {
      in: parameterRange(table('gost-warning-distance')[WARNING_RANGE_KEYS.in]),
      out: parameterRange(table('gost-warning-distance')[WARNING_RANGE_KEYS.out]),
    },
    singleWarningDistance: parameterRange(
      table('gost-single-warning-distance')['Краткосрочные работы, одиночный знак 1.25'],
    ),
    singleWarningMaxSpeedKmh: number('gost-single-warning-max-speed'),
    peakHourShare: (values['peak-hour-share'] as number | null) ?? null,
    b34MaxFrontMetres: number('project-b34-max-front'),
    frontLimitMetres: number('project-front-limit'),
    confirmed,
    evidence,
    sources,
    parameterBasis,
  }
}

/** Правила прототипа: ни один параметр не подтверждён. */
export const PROTOTYPE_RULES: NormativeRules = rulesFrom()

/** Параметры, от которых зависит подсказка способа пропуска. */
export const REGULATION_PARAMETERS = [
  'gost-short-term-hours',
  'gost-work-traffic',
  'odm-signs-hourly',
  'odm-signs-length',
  'odm-alternate-hourly',
  'odm-signs-taper',
  'odm-regulator-distance',
] as const

export function regulationVerified(rules: NormativeRules): boolean {
  return REGULATION_PARAMETERS.every((id) => rules.confirmed[id])
}
