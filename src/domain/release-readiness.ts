import { type NormativeRules } from './normative-parameters'
import { roadNotesBasis } from './road-notes'
import type { Scheme } from './model'
import { roadLayoutProblem } from './road-layout-readiness'
import { distanceTitles } from './normative-defaults'
import { branchPostIds } from './road-layout'

export interface ReleaseIssue {
  message: string
  path?: string
  nodeIds?: number[]
  placementIds?: number[]
}

/**
 * Ошибки целостности, которые нельзя принять отметкой составителя. Пустые текстовые
 * реквизиты здесь не блокируются: их допускается заполнить от руки на бумажном листе.
 * Черновик с этими ошибками остаётся доступен для сверки.
 */
export function inspectReleaseData(scheme: Scheme, rules?: NormativeRules) {
  const issues: ReleaseIssue[] = []
  const add = (path: string, message: string) => issues.push({ path, message })
  const roadProblem = roadLayoutProblem(scheme, rules)
  if (roadProblem) add('roadLayout.automation', roadProblem)
  if (scheme.roadLayout.notes && scheme.roadLayout.notes.basis !== roadNotesBasis(scheme))
    add(
      'roadNotesReviewed',
      'Условия примечаний изменились. Проверьте и подтвердите собственную редакцию на этапе оформления.',
    )
  if (
    scheme.roadLayout.automation &&
    !scheme.roadLayout.automation.profile.find((p) => p.id === 'project-road-profile')?.confirmed
  )
    add(
      'roadLayout.automation.profile',
      'Подтвердите профиль автоматики примыканий в нормативных параметрах и примените полный план.',
    )
  if (!scheme.placements.length) add('placements', 'На листе нет объектов схемы.')
  if (scheme.parameters.location === 'auto')
    add('parameters.location', 'Укажите, находится ли место работ в населённом пункте.')
  if (scheme.parameters.signSize === 'auto')
    add('parameters.signSize', 'Выберите типоразмер знаков на этапе 2.')
  // Условия работ печатаются в примечаниях листа: незаполненное значение дало бы там
  // «уточнить» вместо сведений о работах.
  const { workConditions: conditions, regulation } = scheme.parameters
  if (conditions.kind === 'unknown')
    add(
      'parameters.workConditions.kind',
      'Укажите на этапе 2, краткосрочные работы или долгосрочные.',
    )
  else if (conditions.durationHours === null)
    add(
      'parameters.workConditions.durationHours',
      'Укажите на этапе 2 продолжительность работ в часах.',
    )
  if (conditions.daylight === 'unknown')
    add(
      'parameters.workConditions.daylight',
      'Укажите на этапе 2, выполняются ли работы только в светлое время суток.',
    )
  const b34 = scheme.template.code === 'b34'
  if (b34 && regulation.mode === 'auto')
    add(
      'parameters.regulation.mode',
      'Выберите на этапе 2 способ пропуска транспорта: он указывается в заголовке.',
    )
  if (
    (!b34 || regulation.mode === 'one' || regulation.mode === 'two') &&
    !conditions.regulatorsPresent
  )
    add(
      'parameters.workConditions.regulatorsPresent',
      'Подтвердите на этапе 2 постоянное присутствие регулировщиков в течение всего срока работ.',
    )
  const distances = scheme.parameters.signDistancesMetres
  const reported = new Set<string>()
  const branchIds = branchPostIds(scheme.roadLayout)
  for (const placement of scheme.placements) {
    if (placement.kind !== 'sign-post' || branchIds.has(placement.id)) continue
    if (placement.distance?.by === 'marker' && distances[placement.distance.marker] === null) {
      const marker = `{${placement.distance.marker}}`
      reported.add(marker)
      add(
        'parameters.signDistancesMetres.' + placement.distance.marker,
        `Стойка № ${placement.id}: не заполнено расстояние «${distanceTitles[placement.distance.marker]}» на этапе 2.`,
      )
    }
    const unresolved = (placement.distanceLabel?.match(/\{[^{}]*\}/g) ?? []).filter((marker) => {
      const key = marker.slice(1, -1)
      return !Object.hasOwn(distances, key) || distances[key as keyof typeof distances] === null
    })
    for (const marker of unresolved) reported.add(marker)
    if (unresolved.length)
      issues.push({
        message: `Стойка № ${placement.id}: не заполнено расстояние ${unresolved.join(', ')}.`,
        placementIds: [placement.id],
      })
  }
  return { issues, reportedMarkers: [...reported] }
}

export function sheetTextProblems(
  labels: readonly string[],
  reportedMarkers: readonly string[],
): string[] {
  const reported = new Set(reportedMarkers)
  const stray = new Set<string>()
  for (const label of labels) {
    for (const marker of label.match(/\{[^{}]*\}/g) ?? [])
      if (!reported.has(marker)) stray.add(marker)
  }
  if (stray.size)
    return [
      `В надписях листа осталась незаполненная подстановка ${[...stray].join(', ')}. Замените её значением.`,
    ]
  return []
}

/** Compatibility for callers checking a scheme with its existing drawing. */
export function releaseProblems<T extends { t: string; text?: string }>(
  scheme: Scheme,
  nodes: readonly T[] = [],
  rules?: NormativeRules,
): string[] {
  const { issues, reportedMarkers } = inspectReleaseData(scheme, rules)
  return [
    ...issues.map((issue) => issue.message),
    ...sheetTextProblems(
      nodes.flatMap((node) => (node.t === 'text' && node.text ? [node.text] : [])),
      reportedMarkers,
    ),
  ]
}
