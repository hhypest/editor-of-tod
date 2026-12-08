import type { ReviewFinding } from '../shared/review-finding'
import type { Scheme } from './model'
import type { NormativeRules } from './normative-parameters'
import { usesTwoRegulators } from './template-placements'
import { anchorCoordinates, placementCoordinates } from './placement-workspace'

/**
 * Регулировщики на листе должны соответствовать выбранному способу пропуска. Два (Б.33 всегда,
 * Б.34 по выбору) стоят у начала и конца места работ, каждый вне рабочей зоны Z0–Z1 и не ближе
 * расстояния по табл. 5 ОДМ со стороны своего направления (п. 13.7.3). Один регулировщик
 * (п. 13.7.5) стоит вне рабочей зоны и не ближе расстояния по табл. 5 до неё — место одного
 * регулировщика подтверждено составителем при приёмке 15.10.2026 (issue #94).
 * Несоответствие нельзя принять отметкой: пункт блокирует выпуск листа, пока объекты не
 * исправлены (решение владельца 05.10.2026 по CR-02). Без замечаний пункт не показывается.
 */
export function regulatorDistanceFinding(
  scheme: Scheme,
  rules: NormativeRules,
): ReviewFinding | null {
  const two = usesTwoRegulators(scheme)
  const one = scheme.template.code === 'b34' && scheme.parameters.regulation.mode === 'one'
  if (!two && !one) return null
  const zone = scheme.parameters.workZones[scheme.template.code]
  if (!zone) return null
  const expected = two ? 2 : 1
  const source = rules.sources['odm-regulator-distance']
  const zoneSpeed = scheme.parameters.speedStagesKmh[2]
  const base = {
    id: 'regulator-distance',
    kind: 'verify' as const,
    title: 'Регулировщики на листе',
    path: 'placements' as const,
  }
  const regulators = scheme.placements.filter(
    (placement) => placement.kind === 'element' && placement.elementKind === 'reg',
  )
  if (!two) {
    if (regulators.length !== expected) {
      const detail = `Выбран пропуск транспорта одним регулировщиком (ОДМ 218.6.019-2016, п. 13.7.5), на листе регулировщиков: ${regulators.length} из ${expected}. Пересоберите шаблон на этапе 3 или исправьте объекты.`
      return {
        ...base,
        detail,
        markBlocked: `Выпуск недоступен, пока регулировщики на листе не соответствуют способу пропуска. ${detail}`,
        basis: JSON.stringify([expected, regulators]),
      }
    }
    // Один регулировщик стоит вне рабочей зоны и не ближе расстояния по табл. 5 до неё
    // (ответ приёмки 15.10.2026, issue #94).
    const required = rules.regulatorDistance[zoneSpeed]
    if (required === undefined) {
      const detail = `Скорости в зоне ${zoneSpeed} км/ч нет в таблице расстояний от регулировщика до рабочей зоны (${source}). Укажите на этапе 2 третью ступень скорости из таблицы: ${Object.keys(rules.regulatorDistance).join(', ')} км/ч.`
      return {
        ...base,
        detail,
        markBlocked: `Выпуск недоступен. ${detail}`,
        basis: JSON.stringify([zoneSpeed, scheme.placements]),
      }
    }
    const anchors = anchorCoordinates(scheme)
    const unitsPerMetre = (anchors.Z1 - anchors.Z0) / zone.workMetres
    const problems: string[] = []
    for (const regulator of regulators) {
      const { x } = placementCoordinates(regulator, anchors)
      if (x >= anchors.Z0 && x <= anchors.Z1) {
        problems.push(`№ ${regulator.id} стоит над рабочей зоной`)
        continue
      }
      const metres = (x < anchors.Z0 ? anchors.Z0 - x : x - anchors.Z1) / unitsPerMetre
      if (metres < required - 0.5)
        problems.push(`№ ${regulator.id} — примерно ${Math.round(metres)} м до рабочей зоны`)
    }
    if (!problems.length) return null
    const detail = `Один регулировщик должен стоять вне рабочей зоны, не ближе ${required} м до неё при скорости в зоне ${zoneSpeed} км/ч (${source}): ${problems.join('; ')}. Пересоберите шаблон на этапе 3 или исправьте объекты.`
    return {
      ...base,
      detail,
      markBlocked: `Выпуск недоступен, пока регулировщики на листе не соответствуют способу пропуска. ${detail}`,
      basis: JSON.stringify([required, expected, regulators]),
    }
  }
  const required = rules.regulatorDistance[zoneSpeed]
  if (required === undefined) {
    const detail = `Скорости в зоне ${zoneSpeed} км/ч нет в таблице расстояний от регулировщика до рабочей зоны (${source}). Укажите на этапе 2 третью ступень скорости из таблицы: ${Object.keys(rules.regulatorDistance).join(', ')} км/ч.`
    return {
      ...base,
      detail,
      markBlocked: `Выпуск недоступен. ${detail}`,
      basis: JSON.stringify([zoneSpeed, scheme.placements]),
    }
  }
  const anchors = anchorCoordinates(scheme)
  const unitsPerMetre = (anchors.Z1 - anchors.Z0) / zone.workMetres
  const problems: string[] = []
  if (regulators.length !== expected)
    problems.push(`на листе регулировщиков: ${regulators.length} из ${expected}`)
  let leftCount = 0
  let rightCount = 0
  for (const regulator of regulators) {
    const { x } = placementCoordinates(regulator, anchors)
    if (x >= anchors.Z0 && x <= anchors.Z1) {
      problems.push(`№ ${regulator.id} стоит над рабочей зоной`)
      continue
    }
    if (x < anchors.Z0) leftCount++
    else rightCount++
    const metres = (x < anchors.Z0 ? anchors.Z0 - x : x - anchors.Z1) / unitsPerMetre
    if (metres < required - 0.5)
      problems.push(
        metres <= 0
          ? `№ ${regulator.id} стоит над рабочей зоной`
          : `№ ${regulator.id} — примерно ${Math.round(metres)} м до рабочей зоны`,
      )
  }
  if (leftCount !== 1) problems.push(`со стороны начала работ (Z0): ${leftCount} вместо 1`)
  if (rightCount !== 1) problems.push(`со стороны конца работ (Z1): ${rightCount} вместо 1`)
  if (!problems.length) return null
  const detail = `Два регулировщика должны стоять у начала и конца места работ, не ближе ${required} м до рабочей зоны при скорости ${zoneSpeed} км/ч (${source}): ${problems.join('; ')}. Пересоберите шаблон на этапе 3 или исправьте объекты.`
  return {
    ...base,
    detail,
    markBlocked: `Выпуск недоступен, пока регулировщики на листе не соответствуют способу пропуска. ${detail}`,
    basis: JSON.stringify([required, expected, regulators]),
  }
}
