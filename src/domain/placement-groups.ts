import type { Scheme, SignPlacement } from './model'
import { schemeSchema } from './project-schema'
import { anchorCoordinates, schemeLayout, movePlacements } from './placement-workspace'
import { postMetres } from './post-distance'

type Placement = Scheme['placements'][number]
export type GroupAction = 'copy' | 'opposite' | 'align'

function repeatable(
  scheme: Scheme,
  p: Placement,
): p is SignPlacement & { distance: NonNullable<SignPlacement['distance']> } {
  return (
    p.kind === 'sign-post' &&
    p.distance !== null &&
    postMetres(p.distance, scheme.parameters.signDistancesMetres) !== null &&
    !scheme.roadLayout.links.some((link) => link.placementId === p.id && link.branchPlacement) &&
    !scheme.roadLayout.detached?.some((item) => item.placementId === p.id)
  )
}

export function groupActionProblem(
  scheme: Scheme,
  selected: readonly Placement[],
  action: GroupAction,
): string {
  if (!selected.length) return 'Выберите объекты на листе или в списке.'
  if (action === 'align' && (selected.length < 2 || selected.some((p) => p.kind !== 'sign-post')))
    return 'Для выравнивания выберите две или более стоек.'
  if (action === 'opposite' && !selected.every((p) => repeatable(scheme, p)))
    return 'Для встречного направления выберите стойки основной дороги с заполненным расстоянием до работ.'
  return ''
}

function oppositePost(scheme: Scheme, source: Placement, id: number): SignPlacement {
  if (!repeatable(scheme, source))
    throw new Error('Для этой стойки не задано расстояние на основном подходе.')
  const anchors = anchorCoordinates(scheme)
  const left = source.distance.approach === 'left'
  // Mirror the inactive fallback position about the two work limits as well.
  const sourceX =
    (source.position.anchor === 'abs' ? 0 : anchors[source.position.anchor]) +
    source.position.offsetXSvg
  return {
    ...source,
    id,
    generatedByTemplate: false,
    signIds: [...source.signIds],
    side: source.side === 'up' ? 'down' : 'up',
    stand: source.stand === 'left' ? 'right' : 'left',
    distance: { ...source.distance, approach: left ? 'right' : 'left' },
    position: {
      anchor: left ? 'E' : 'L0',
      offsetXSvg: (left ? anchors.L0 : anchors.E) - sourceX,
      offsetYSvg: -source.position.offsetYSvg,
    },
  }
}

/** Build the entire command against one project. Its caller records exactly one history entry. */
export function applyPlacementGroup(
  scheme: Scheme,
  ids: readonly number[],
  action: GroupAction,
): Scheme {
  const placements = new Map(scheme.placements.map((p) => [p.id, p]))
  const selected = Array.from(new Set(ids), (id) => {
    const item = placements.get(id)
    if (!item) throw new Error('Выбранный объект уже удалён. Повторите выбор.')
    return item
  })
  const problem = groupActionProblem(scheme, selected, action)
  if (problem) throw new Error(problem)
  if (action === 'align') {
    const layout = schemeLayout(scheme)
    const y = layout.coordinates(selected[0]!).y
    return movePlacements(
      scheme,
      selected.slice(1).map((p) => ({ id: p.id, dx: 0, dy: y - layout.coordinates(p).y })),
    )
  }
  const copies: Placement[] = []
  const links = [...scheme.roadLayout.links]
  let nextId = scheme.nextPlacementId
  // Small offset in drawing units so that the original can still be selected.
  const offset = 16
  for (const p of selected) {
    const id = nextId++
    let copy: Placement
    if (action === 'opposite') copy = oppositePost(scheme, p, id)
    else {
      const link = scheme.roadLayout.links.find((item) => item.placementId === p.id)
      if (link)
        links.push({
          placementId: id,
          nodeId: link.nodeId,
          role: link.role,
          origin: 'manual',
          installation: null,
          ...(link.branchPlacement
            ? {
                branchPlacement: {
                  ...link.branchPlacement,
                  // Prefer a step towards the node so a post at the outer limit can still be copied.
                  alongSvg:
                    link.branchPlacement.alongSvg < offset
                      ? link.branchPlacement.alongSvg + offset
                      : link.branchPlacement.alongSvg - offset,
                },
              }
            : {}),
        })
      copy =
        p.kind === 'element'
          ? {
              ...p,
              id,
              generatedByTemplate: false,
              position: { ...p.position, ySvg: p.position.ySvg + offset },
              sizeSvg: { ...p.sizeSvg },
            }
          : {
              ...p,
              id,
              generatedByTemplate: false,
              signIds: [...p.signIds],
              position: {
                ...p.position,
                offsetYSvg: p.position.offsetYSvg + (link?.branchPlacement ? 0 : offset),
              },
            }
    }
    delete copy.templateSlot
    copies.push(copy)
  }
  const result = schemeSchema.safeParse({
    ...scheme,
    placements: [...scheme.placements, ...copies],
    nextPlacementId: nextId,
    roadLayout: { ...scheme.roadLayout, links },
  })
  if (!result.success)
    throw new Error(
      'Не удалось создать всю группу. Проверьте допустимое число и положение объектов.',
    )
  return result.data
}
