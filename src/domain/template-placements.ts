import { isTaperCone } from './taper-cones'
import { roadLayoutProblem } from './road-layout-readiness'
import { schemeSchema } from './project-schema'
import type { Scheme } from './model'
import { PROTOTYPE_RULES, type NormativeRules } from './normative-rules'
import { workConditionProblems } from './work-conditions'
import { anchorCoordinates } from './placement-workspace'
import { distanceTitles, type DistanceField } from './normative-defaults'
import { draftTemplateProfile } from './template-profile'

type Placement = Scheme['placements'][number]

export { draftTemplateProfile }

export class TemplateBuildError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TemplateBuildError'
  }
}

function templateSignCodes(temporary: boolean) {
  const yellow = (code: string): string => (temporary ? `${code}_ж` : code)
  // В архиве знак 3.24 со значением 50 хранится как «3.24», остальные — «3.24_N».
  const speed = (kmh: number): string => {
    if (!Number.isInteger(kmh))
      throw new TemplateBuildError('Скорости для знаков 3.24 укажите целыми числами км/ч.')
    return yellow(kmh === 50 ? '3.24' : `3.24_${kmh}`)
  }
  return { yellow, speed }
}

export function postCompositions(parameters: Scheme['parameters'], approach: 'left' | 'right') {
  const { yellow, speed } = templateSignCodes(parameters.yellowTemporarySigns)
  const [first, second] = parameters.speedStagesKmh
  return [
    {
      title: 'Ступень скорости и запрет обгона',
      codes: Number.isInteger(first) ? [speed(first), yellow('3.20')] : [],
    },
    {
      title: 'Сужение и ограничение скорости',
      codes: Number.isInteger(second)
        ? [yellow(approach === 'left' ? '1.20.2' : '1.20.3'), speed(second)]
        : [],
    },
  ]
}

/** Два регулировщика: Б.33 всегда, Б.34 — при выбранном регулировании двумя регулировщиками. */
export function usesTwoRegulators(scheme: Scheme): boolean {
  return (
    scheme.template.code === 'b33' ||
    (scheme.template.code === 'b34' && scheme.parameters.regulation.mode === 'two')
  )
}

function checkConditions(scheme: Scheme, rules: NormativeRules): void {
  const problems = workConditionProblems(scheme, rules)
  if (problems.length) throw new TemplateBuildError(problems[0]!)
  const { parameters, template } = scheme
  if (parameters.location === 'auto') {
    throw new TemplateBuildError('На этапе 2 укажите, находится ли переезд в населённом пункте.')
  }
  if (parameters.location === 'in' && parameters.approachSpeedKmh === null) {
    throw new TemplateBuildError(
      'На этапе 2 укажите разрешённую скорость на подходе: от неё считаются ступени скорости в населённом пункте.',
    )
  }
  // Регулировщики ставятся по табл. 5 ОДМ: скорость в зоне должна быть в таблице, иначе
  // минимальное расстояние не определено. Два — Б.33 всегда, Б.34 по решению; один —
  // Б.34 при пропуске одним регулировщиком (п. 13.7.5; приёмка 15.10.2026, issue #94).
  if (usesTwoRegulators(scheme) || parameters.regulation.mode === 'one') {
    const zoneSpeed = parameters.speedStagesKmh[2]
    if (rules.regulatorDistance[zoneSpeed] === undefined) {
      const speeds = Object.keys(rules.regulatorDistance).join(', ')
      throw new TemplateBuildError(
        `Скорости в зоне ${zoneSpeed} км/ч нет в таблице расстояний от регулировщика до рабочей зоны (${rules.sources['odm-regulator-distance']}). Укажите третью ступень скорости из таблицы: ${speeds} км/ч.`,
      )
    }
  }
  if (template.code !== 'b34') return
  if (
    parameters.regulation.mode === 'signs' &&
    parameters.workZones.b34?.taperMetres !== rules.signsTaperMetres
  )
    throw new TemplateBuildError(
      `Для знаков 2.6/2.7 проверьте и укажите отгон ${rules.signsTaperMetres} м (${rules.sources['odm-signs-taper']}).`,
    )
}

/**
 * Табличка 8.1.1 у знака 2.6 перед сужением: расстояние берётся только из введённого значения,
 * без подстановки и округления. В архиве табличка «300 м» хранится как «8.1.1», остальные —
 * «8.1.1_N»; отсутствующая в архиве табличка рисуется на листе программно.
 */
function distancePlate(metres: number | null, marker: DistanceField): string {
  if (metres === null)
    throw new TemplateBuildError(
      `На этапе 2 укажите расстояние «${distanceTitles[marker]}»: по нему подписывается табличка 8.1.1 у знака 2.6.`,
    )
  if (!Number.isInteger(metres) || metres <= 0)
    throw new TemplateBuildError(
      `Расстояние «${distanceTitles[marker]}» для таблички 8.1.1 укажите целым числом метров.`,
    )
  return metres === 300 ? '8.1.1' : `8.1.1_${metres}`
}

/**
 * Протяжённость опасного участка для таблички 8.2.1 «Зона действия» при повторном знаке 1.25:
 * от начала отвода до конца работ — отвод + буфер + фронт активной зоны (ГОСТ Р 52289-2019,
 * п. 5.9.5; ОДМ 218.6.019-2016, п. 9.1.2.3 о повторном знаке 1.25 с табличкой 8.2.1).
 * Округляется до целых метров (решение составителя 30.09.2026), половина — вверх: 47,5 → 48.
 * Перед округлением убирается погрешность сложения дробей (10,1 + 10 + 27,4 = 47,5, а не 47,4999…).
 */
export function dangerousSectionMetres(scheme: Scheme): number | null {
  const zone = scheme.parameters.workZones[scheme.template.code]
  if (!zone) return null
  const sum = zone.taperMetres + zone.bufferMetres + zone.workMetres
  return Math.round(Number(sum.toFixed(6)))
}

/** Код таблички 8.2.1 с протяжённостью: «8.2.1_47»; лист рисует число поверх изображения ГОСТ. */
export function zonePlateCode(scheme: Scheme): string {
  const metres = dangerousSectionMetres(scheme)
  if (metres === null)
    throw new TemplateBuildError('На этапе 2 укажите размеры зоны работ выбранного варианта.')
  return `8.2.1_${metres}`
}

/**
 * Промежуточные ступени скорости в населённом пункте: шаг не более `stepKmh` (нормативный
 * параметр «шаг ступенчатого ограничения», ГОСТ Р 52289, п. 5.4.22) до скорости в зоне.
 */
export function settlementSteps(approachKmh: number, zoneKmh: number, stepKmh = 20): number[] {
  const steps: number[] = []
  let current = approachKmh
  while (current - zoneKmh > stepKmh) {
    current -= stepKmh
    steps.push(current)
  }
  return steps
}

/**
 * Builds only schematic objects. Состав стоек повторяет рисунки Б.33/Б.34 ОДМ 218.6.019-2016:
 * предупреждение 1.25, ступени скорости 3.24 с запретом обгона 3.20, сужение 1.20.2/1.20.3,
 * знак 1.25 с табличкой 8.2.1 (протяжённость от начала отвода до конца работ) у начала работ,
 * конец ограничений 3.31; для Б.34 со знаками
 * приоритета — 2.6 с табличкой 8.1.1 и 2.7. Generated objects can be rebuilt without touching
 * manual edits.
 */
export function buildTemplatePlacements(
  scheme: Scheme,
  rules: NormativeRules = PROTOTYPE_RULES,
): Placement[] {
  const roadProblem = roadLayoutProblem(scheme)
  if (roadProblem) throw new TemplateBuildError(roadProblem)
  if (scheme.roadLayout.nodes.length)
    throw new TemplateBuildError('Используйте полный план расстановки примыканий на этапе 3.')
  return buildBaseTemplatePlacements(scheme, rules)
}
export function buildBaseTemplatePlacements(
  scheme: Scheme,
  rules: NormativeRules = PROTOTYPE_RULES,
): Placement[] {
  checkConditions(scheme, rules)
  const { parameters, template } = scheme
  const shortFront = template.code === 'b34'
  const priority = shortFront && parameters.regulation.mode === 'signs'
  const { yellow, speed } = templateSignCodes(parameters.yellowTemporarySigns)
  const [first, second, zone] = parameters.speedStagesKmh
  const zonePlate = zonePlateCode(scheme)
  const entry = priority ? [yellow('2.6'), zonePlate, '1.25'] : [zonePlate, '1.25']
  const exit = priority ? ['1.25', zonePlate, '2.7'] : ['1.25', zonePlate]
  const distances = parameters.signDistancesMetres

  let id = Math.max(scheme.nextPlacementId, 1 + Math.max(0, ...scheme.placements.map((p) => p.id)))
  const placements: Placement[] = []
  /**
   * Места стоек называются по смыслу, а не по порядку: при переходе между раскладками
   * (вне/в населённом пункте, знаки/регулировщики) ручная правка заменяет только ту же стойку.
   */
  const post = (
    slot: `${'L' | 'R'}:${'warning' | 'speed1' | 'narrowing' | 'zone-speed' | 'start' | 'end'}`,
    signIds: string[],
    anchor: 'L0' | 'E',
    offsetXSvg: number,
    side: 'up' | 'down',
    stand: 'left' | 'right',
    /** Поле расстояния этапа 2, `0` — у начала работ, `null` — стойка за зоной без расстояния. */
    distance: DistanceField | 0 | null,
  ): void => {
    // Подход следует из привязки: стойки левого подхода стоят от L0, правого — от E. Стойки
    // «конец ограничений» относятся ко встречному подходу и расстояния до начала работ не имеют.
    const approach = slot.startsWith('L:') ? 'left' : 'right'
    placements.push({
      kind: 'sign-post',
      id: id++,
      generatedByTemplate: true,
      templateSlot: `post2:${slot}`,
      position: { anchor, offsetXSvg, offsetYSvg: 0 },
      side,
      stand,
      signIds,
      distance:
        distance === null
          ? null
          : distance === 0
            ? { by: 'metres', approach, metres: 0 }
            : { by: 'marker', approach, marker: distance },
      distanceLabel: null,
    })
  }

  if (parameters.location === 'out') {
    const { before, after } =
      draftTemplateProfile.offsets.outside[priority ? 'priority' : 'regular']
    // Подход слева (нижняя полоса): 300 → 250 → 150 → 50 → 0 м.
    post('L:warning', ['1.25'], 'L0', before[0], 'down', 'left', 'd300')
    post('L:speed1', [speed(first), yellow('3.20')], 'L0', before[1], 'down', 'left', 'd250')
    post(
      'L:narrowing',
      priority
        ? [speed(second), yellow('1.20.2'), yellow('2.6'), distancePlate(distances.d150, 'd150')]
        : [speed(second), yellow('1.20.2')],
      'L0',
      before[2],
      'down',
      'left',
      'd150',
    )
    post('L:zone-speed', [speed(zone)], 'L0', before[3], 'down', 'left', 'd50')
    post('L:start', entry, 'L0', -2, 'down', 'right', 0)
    post('L:end', [yellow('3.20'), '3.31'], 'L0', before[1], 'up', 'left', null)
    // Подход справа (верхняя полоса): 0 → 50 → 150 → 250 → 300 м.
    post('R:start', exit, 'E', 2, 'up', 'left', 0)
    post('R:zone-speed', [speed(zone)], 'E', after[0], 'up', 'right', 'd50')
    post('R:narrowing', [yellow('1.20.3'), speed(second)], 'E', after[1], 'up', 'right', 'd150')
    post('R:speed1', [yellow('3.20'), speed(first)], 'E', after[2], 'up', 'right', 'd250')
    post('R:warning', ['1.25'], 'E', after[3], 'up', 'right', 'd300')
    post('R:end', ['3.31', yellow('3.20')], 'E', after[2], 'down', 'right', null)
  } else {
    const layout = draftTemplateProfile.offsets.settlement[priority ? 'priority' : 'regular']
    const steps = settlementSteps(parameters.approachSpeedKmh!, zone, rules.speedStepKmh).map(speed)
    post('L:warning', ['1.25', ...steps], 'L0', layout.far, 'down', 'left', 'n100')
    post(
      'L:narrowing',
      priority
        ? [
            speed(zone),
            yellow('3.20'),
            yellow('1.20.2'),
            yellow('2.6'),
            distancePlate(distances.n50, 'n50'),
          ]
        : [speed(zone), yellow('3.20'), yellow('1.20.2')],
      'L0',
      layout.near,
      'down',
      'left',
      'n50',
    )
    post('L:start', entry, 'L0', -2, 'down', 'right', 0)
    post('L:end', [yellow('3.20'), '3.31'], 'L0', layout.near, 'up', 'left', null)
    post('R:start', exit, 'E', 2, 'up', 'left', 0)
    post(
      'R:narrowing',
      [yellow('1.20.3'), yellow('3.20'), speed(zone)],
      'E',
      layout.afterNear,
      'up',
      'right',
      'n50',
    )
    post(
      'R:warning',
      [...[...steps].reverse(), '1.25'],
      'E',
      layout.afterFar,
      'up',
      'right',
      'n100',
    )
    post('R:end', ['3.31', yellow('3.20')], 'E', layout.afterNear, 'down', 'right', null)
  }

  const element = (
    kind: 'complex' | 'car' | 'reg' | 'pit',
    anchor: 'L0' | 'L1' | 'Z0' | 'Z1' | 'E',
    offsetXSvg: number,
    ySvg: number,
    width: number,
    height: number,
    zoneFraction?: number,
  ): void => {
    placements.push({
      kind: 'element',
      id: id++,
      generatedByTemplate: true,
      templateSlot: `${kind}2:${anchor}:${zoneFraction ?? offsetXSvg}`,
      elementKind: kind,
      position: {
        anchor,
        offsetXSvg,
        ySvg,
        ...(zoneFraction === undefined ? {} : { zoneFraction }),
      },
      sizeSvg: { width, height },
      text: null,
      fontSizeSvg: null,
      bold: false,
    })
  }
  // Переносной комплекс перед отводом и машина прикрытия у начала зоны (рис. Б.33, Б.34).
  element('complex', 'L0', -48, 486, 46, 40)
  element('car', 'L1', 6, 474, 58, 58)
  // Два регулировщика — у начала и конца места работ (ОДМ 218.6.019-2016, п. 13.7.3), каждый
  // не ближе расстояния по табл. 5 до рабочей зоны (Z0–Z1) со стороны своего направления.
  // Для движения справа начало рабочей зоны — Z1: регулировщик стоит правее неё.
  const anchors = anchorCoordinates(scheme)
  const workZone = parameters.workZones[template.code]
  const unitsPerMetre = workZone ? (anchors.Z1 - anchors.Z0) / workZone.workMetres : 0
  const regulatorMetres = rules.regulatorDistance[zone] ?? null
  const regulatorUnits = regulatorMetres === null ? 0 : Math.round(regulatorMetres * unitsPerMetre)
  const twoRegulators = (leftPrototype: number, rightMargin: number, topY: number): void => {
    // Слева: у начала отвода, но не ближе табл. 5 до Z0.
    const leftX = Math.min(anchors.L0 + leftPrototype, anchors.Z0 - regulatorUnits)
    element('reg', 'L0', Math.round(leftX - anchors.L0), 518, 22, 30)
    // Справа: за концом места работ (E) и не ближе табл. 5 от Z1.
    const rightX = Math.max(anchors.E + rightMargin, anchors.Z1 + regulatorUnits)
    element('reg', 'E', Math.round(rightX - anchors.E), topY, 22, 30)
  }
  if (!shortFront) {
    twoRegulators(-95, 70, 368)
  } else {
    element('complex', 'Z1', -22, 462, 46, 40)
    if (parameters.frontStyle !== 'solid')
      for (const [fraction, y, width, height] of [
        [0.06, 478, 40, 18],
        [0.32, 490, 28, 18],
        [0.56, 480, 32, 16],
        [0.78, 491, 24, 17],
      ] as const)
        element('pit', 'Z0', 0, y, width, height, fraction)
    if (parameters.regulation.mode === 'one') {
      // Один регулировщик — со стороны начала работ, не ближе расстояния по табл. 5 до
      // рабочей зоны (ОДМ 218.6.019-2016, п. 13.7.5, табл. 5; ответ приёмки 15.10.2026, #94).
      const leftX = Math.min(anchors.L0 - 100, anchors.Z0 - regulatorUnits)
      element('reg', 'L0', Math.round(leftX - anchors.L0), 366, 22, 30)
    }
    if (parameters.regulation.mode === 'two') twoRegulators(-100, 40, 366)
  }
  return placements
}

export function rebuildTemplatePlacements(
  scheme: Scheme,
  rules: NormativeRules = PROTOTYPE_RULES,
): {
  scheme: Scheme
  keptSlots: number
  /** Вручную изменённые объекты прежней версии шаблона: у них нет места в новой раскладке. */
  staleSlots: number
} {
  const manual = scheme.placements.filter((placement) => !placement.generatedByTemplate)
  const taken = new Set(
    manual.filter((p) => !isTaperCone(p)).flatMap((placement) => placement.templateSlot ?? []),
  )
  const built = buildTemplatePlacements({ ...scheme, placements: manual }, rules)
  const current = new Set(built.flatMap((placement) => placement.templateSlot ?? []))
  const generated = built.filter(
    (placement) => !placement.templateSlot || !taken.has(placement.templateSlot),
  )
  return {
    scheme: schemeSchema.parse({
      ...scheme,
      template: { ...scheme.template, projectionVersion: draftTemplateProfile.id },
      placements: [...manual, ...generated],
      nextPlacementId: Math.max(
        scheme.nextPlacementId,
        ...generated.map((placement) => placement.id + 1),
      ),
    }),
    keptSlots: [...taken].filter((slot) => current.has(slot)).length,
    staleSlots: [...taken].filter((slot) => !current.has(slot)).length,
  }
}
