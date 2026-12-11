import {
  createRoadObjectLinkDraft,
  editedRoadObjectLinks,
  RoadObjectLinkEditError,
  type RoadObjectLinkDraft,
} from './road-object-link-draft'
import type { RoadLayout } from './road-layout'
import { markRoadCalculationEdited, roadValuesEqual } from './road-calculation-state'
import { schemeSchema } from './project-schema'
import type { Approach, DistanceMarker, Scheme, SignPlacement } from './model'

type Placement = Scheme['placements'][number]
type Anchor = SignPlacement['position']['anchor']
type BaseDraft = { id: number | null; anchor: Anchor; x: string; y: string }

export type PlacementDraft =
  | (BaseDraft & {
      kind: 'sign-post'
      side: SignPlacement['side']
      stand: SignPlacement['stand']
      signCodes: string
      /** Подпись стойки без расстояния; у стойки с расстоянием не используется. */
      distanceLabel: string
      /**
       * Откуда берётся расстояние до начала работ: поле этапа 2 (`d150` и т. д.), собственное
       * число (`own`) или его нет (`none` — положение задано привязкой и X).
       */
      distanceMode: DistanceMarker | 'own' | 'none'
      approach: Approach
      distanceMetres: string
      roadLink?: RoadObjectLinkDraft
    })
  | (BaseDraft & {
      kind: 'element'
      elementKind: Extract<Placement, { kind: 'element' }>['elementKind']
      width: string
      height: string
      text: string
      fontSize: string
      bold: boolean
    })

export class PlacementEditError extends Error {
  readonly field?: string
  constructor(message: string, field?: string) {
    super(message)
    this.name = 'PlacementEditError'
    this.field = field
  }
}

export function createPlacementDraft(
  placement: Placement,
  roadLayout?: RoadLayout,
): PlacementDraft {
  if (placement.kind === 'sign-post') {
    return {
      kind: 'sign-post',
      ...(roadLayout?.nodes.length
        ? {
            roadLink: createRoadObjectLinkDraft(
              roadLayout.links.find((link) => link.placementId === placement.id),
            ),
          }
        : {}),
      id: placement.id,
      anchor: placement.position.anchor,
      x: String(placement.position.offsetXSvg),
      y: String(placement.position.offsetYSvg),
      side: placement.side,
      stand: placement.stand,
      signCodes: placement.signIds.join(', '),
      distanceLabel: placement.distanceLabel ?? '',
      distanceMode: !placement.distance
        ? 'none'
        : placement.distance.by === 'marker'
          ? placement.distance.marker
          : 'own',
      // Без расстояния подход подсказывает сторона: знаки подхода слева стоят под дорогой.
      approach: placement.distance?.approach ?? (placement.side === 'down' ? 'left' : 'right'),
      distanceMetres: placement.distance?.by === 'metres' ? String(placement.distance.metres) : '',
    }
  }
  return {
    kind: 'element',
    id: placement.id,
    anchor: placement.position.anchor,
    x: String(placement.position.offsetXSvg),
    y: String(placement.position.ySvg),
    elementKind: placement.elementKind,
    width: String(placement.sizeSvg.width),
    height: String(placement.sizeSvg.height),
    text: placement.text ?? '',
    fontSize: placement.fontSizeSvg?.toString() ?? '',
    bold: placement.bold,
  }
}

/**
 * Новая стойка. С `approach` — стойка с расстоянием до начала работ (его вводит составитель):
 * сторона дороги и опора ставятся как у стоек шаблона для этого подхода. Без аргумента —
 * стойка без расстояния на условных координатах.
 */
export function newSignDraft(approach?: Approach): PlacementDraft {
  return {
    kind: 'sign-post',
    id: null,
    anchor: 'abs',
    x: '0',
    y: '0',
    side: approach === 'left' ? 'down' : 'up',
    stand: approach === 'left' ? 'left' : 'right',
    signCodes: '',
    distanceLabel: '',
    distanceMode: approach ? 'own' : 'none',
    approach: approach ?? 'right',
    distanceMetres: '',
  }
}

export function newTextDraft(): PlacementDraft {
  return {
    kind: 'element',
    id: null,
    anchor: 'abs',
    x: '0',
    y: '0',
    elementKind: 'text',
    width: '0',
    height: '0',
    text: '',
    fontSize: '14',
    bold: false,
  }
}

export function newSymbolDraft(
  kind: 'reg' | 'car' | 'cone' | 'complex' | 'pit',
  x: number,
  y: number,
): PlacementDraft {
  const sizes = {
    reg: [30, 48],
    car: [92, 65],
    cone: [25, 31],
    complex: [82, 65],
    pit: [80, 36],
  } as const
  return {
    kind: 'element',
    id: null,
    anchor: 'abs',
    x: String(x),
    y: String(y),
    elementKind: kind,
    width: String(sizes[kind][0]),
    height: String(sizes[kind][1]),
    text: '',
    fontSize: '',
    bold: false,
  }
}

function numberField(value: string, name: string, key: string, minimum?: number): number {
  const normalized = value.trim().replace(',', '.')
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    throw new PlacementEditError(`Поле «${name}»: введите число.`, 'placement.' + key)
  }
  const number = Number(normalized)
  if (!Number.isFinite(number) || (minimum !== undefined && number < minimum)) {
    throw new PlacementEditError(`Поле «${name}»: недопустимое значение.`, 'placement.' + key)
  }
  return number
}

function optionalFontSize(value: string): number | null {
  if (!value.trim()) return null
  const size = numberField(value, 'Размер шрифта', 'fontSize', 0)
  if (size === 0)
    throw new PlacementEditError('Размер шрифта должен быть положительным.', 'placement.fontSize')
  return size
}

function placementFromDraft(
  draft: PlacementDraft,
  id: number,
  main?: SignPlacement | null,
): Placement {
  const x = main !== undefined ? (main?.position.offsetXSvg ?? 0) : numberField(draft.x, 'X', 'x')
  const y = main !== undefined ? (main?.position.offsetYSvg ?? 0) : numberField(draft.y, 'Y', 'y')
  if (draft.kind === 'sign-post') {
    const signIds = draft.signCodes
      .split(/[,;\n]/)
      .map((code) => code.trim())
      .filter(Boolean)
    if (!signIds.length || signIds.length > 20 || signIds.some((code) => code.length > 120)) {
      throw new PlacementEditError(
        'На стойке должно быть от 1 до 20 кодов знаков до 120 символов.',
        'placement.signCodes',
      )
    }
    const distance: SignPlacement['distance'] =
      main !== undefined
        ? (main?.distance ?? null)
        : draft.distanceMode === 'none'
          ? null
          : draft.distanceMode === 'own'
            ? {
                by: 'metres',
                approach: draft.approach,
                metres: numberField(
                  draft.distanceMetres,
                  'Расстояние до начала работ, м',
                  'distanceMetres',
                  0,
                ),
              }
            : { by: 'marker', approach: draft.approach, marker: draft.distanceMode }
    return {
      kind: 'sign-post',
      id,
      generatedByTemplate: false,
      position: main
        ? { ...main.position }
        : { anchor: main === null ? 'abs' : draft.anchor, offsetXSvg: x, offsetYSvg: y },
      side: draft.side,
      stand: draft.stand,
      signIds,
      distance,
      // Подпись стойки с расстоянием строится из него.
      distanceLabel:
        main !== undefined
          ? (main?.distanceLabel ?? null)
          : distance
            ? null
            : draft.distanceLabel.trim() || null,
    }
  }
  if (draft.elementKind === 'text' && !draft.text.trim()) {
    throw new PlacementEditError('Текстовая надпись не может быть пустой.', 'placement.text')
  }
  return {
    kind: 'element',
    id,
    generatedByTemplate: false,
    elementKind: draft.elementKind,
    position: { anchor: draft.anchor, offsetXSvg: x, ySvg: y },
    sizeSvg: {
      width: numberField(draft.width, 'Ширина', 'width', 0),
      height: numberField(draft.height, 'Высота', 'height', 0),
    },
    text: draft.text || null,
    fontSizeSvg: optionalFontSize(draft.fontSize),
    bold: draft.bold,
  }
}

/** Форма не показывает место в шаблоне и долю положения в зоне — переносим их из прежнего объекта. */
function keepTemplateContext(placement: Placement, existing: Placement | undefined): Placement {
  if (!existing) return placement
  const withSlot = existing.templateSlot
    ? { ...placement, templateSlot: existing.templateSlot }
    : placement
  if (
    withSlot.kind === 'element' &&
    existing.kind === 'element' &&
    existing.position.zoneFraction !== undefined &&
    existing.position.anchor === withSlot.position.anchor
  ) {
    return {
      ...withSlot,
      position: { ...withSlot.position, zoneFraction: existing.position.zoneFraction },
    }
  }
  return withSlot
}

function checked(candidate: Scheme): Scheme {
  const result = schemeSchema.safeParse(candidate)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new PlacementEditError(
      `Поле «${issue?.path.join('.') || 'проект'}» не прошло проверку: ${issue?.message || 'недопустимое значение'}.`,
    )
  }
  return result.data
}

export function savePlacement(
  scheme: Scheme,
  draft: PlacementDraft,
  mode: 'object' | 'field' = 'object',
): Scheme {
  const existing = draft.id === null ? undefined : scheme.placements.find((p) => p.id === draft.id)
  if (draft.id !== null && (!existing || existing.kind !== draft.kind)) {
    throw new PlacementEditError('Выбранный объект больше не существует или изменил тип.')
  }
  if (
    existing?.kind === 'element' &&
    draft.kind === 'element' &&
    existing.elementKind !== draft.elementKind
  ) {
    throw new PlacementEditError('Тип существующего элемента менять нельзя.')
  }
  const id = draft.id ?? scheme.nextPlacementId
  let links = scheme.roadLayout.links
  if (draft.kind === 'sign-post') {
    try {
      links = editedRoadObjectLinks(scheme.roadLayout, id, draft.roadLink)
    } catch (cause) {
      if (cause instanceof RoadObjectLinkEditError) throw new PlacementEditError(cause.message)
      throw cause
    }
  }
  const attached = links.some((link) => link.placementId === id && link.branchPlacement)
  const main =
    attached && draft.kind === 'sign-post'
      ? existing?.kind === 'sign-post'
        ? existing
        : null
      : undefined
  const placement = keepTemplateContext(placementFromDraft(draft, id, main), existing)
  let roadLayout = {
    ...scheme.roadLayout,
    links,
    ...(scheme.roadLayout.detached && links.some((link) => link.placementId === id)
      ? { detached: scheme.roadLayout.detached?.filter((item) => item.placementId !== id) }
      : {}),
  }
  if (existing) {
    // Finishing a field with equivalent notation must not claim ownership of a template slot.
    const samePlacement = roadValuesEqual(
      existing,
      mode === 'field'
        ? { ...placement, generatedByTemplate: existing.generatedByTemplate }
        : placement,
    )
    const sameLink = roadValuesEqual(
      scheme.roadLayout.links.find((link) => link.placementId === id),
      links.find((link) => link.placementId === id),
    )
    if (samePlacement && sameLink) return scheme
    roadLayout = markRoadCalculationEdited(roadLayout, id)
  }
  if (
    existing &&
    (!roadValuesEqual(existing.position, placement.position) ||
      (existing.kind === 'sign-post' &&
        placement.kind === 'sign-post' &&
        !roadValuesEqual(existing.distance, placement.distance))) &&
    roadLayout.automation
  ) {
    roadLayout = {
      ...roadLayout,
      automation: {
        ...roadLayout.automation,
        layoutPositions: roadLayout.automation.layoutPositions?.filter(
          (item) => item.placementId !== id,
        ),
      },
    }
  }
  return checked({
    ...scheme,
    roadLayout,
    placements:
      draft.id === null
        ? [...scheme.placements, placement]
        : scheme.placements.map((item) => (item.id === id ? placement : item)),
    nextPlacementId: draft.id === null ? id + 1 : scheme.nextPlacementId,
  })
}

export function removePlacement(scheme: Scheme, id: number): Scheme {
  return removePlacements(scheme, [id])
}

/** Preserve every linked post and its original order before validating the complete selection. */
export function removePlacements(scheme: Scheme, ids: readonly number[]): Scheme {
  if (!ids.length) return scheme
  const selected = new Set(ids)
  const present = new Set(scheme.placements.map((p) => p.id))
  for (const id of selected)
    if (!present.has(id)) throw new PlacementEditError(`Объект ${id} не найден.`)
  const links = new Map(scheme.roadLayout.links.map((link) => [link.placementId, link]))
  const excluded = scheme.placements.flatMap((post) => {
    const link = links.get(post.id)
    return selected.has(post.id) && post.kind === 'sign-post' && link ? [{ post, link }] : []
  })
  return checked({
    ...scheme,
    ...(excluded.length
      ? {
          roadObjectExclusions: {
            objects: [...(scheme.roadObjectExclusions?.objects ?? []), ...excluded],
            placementOrder: retainedOrder(
              scheme.roadObjectExclusions?.placementOrder,
              scheme.placements.map((item) => item.id),
              scheme.roadObjectExclusions?.objects.map((item) => item.post.id) ?? [],
            ),
            linkOrder: retainedOrder(
              scheme.roadObjectExclusions?.linkOrder,
              scheme.roadLayout.links.map((item) => item.placementId),
              scheme.roadObjectExclusions?.objects.map((item) => item.post.id) ?? [],
            ),
          },
        }
      : {}),
    placements: scheme.placements.filter((placement) => !selected.has(placement.id)),
    roadLayout: {
      ...scheme.roadLayout,
      links: scheme.roadLayout.links.filter((link) => !selected.has(link.placementId)),
    },
  })
}

/** Restore the reserved ID and exact recorded post/link, without re-running placement rules. */
export function restoreRoadPlacement(scheme: Scheme, id: number): Scheme {
  const excluded = scheme.roadObjectExclusions?.objects.find((item) => item.post.id === id)
  if (!excluded) throw new PlacementEditError('Исключённая стойка не найдена.')
  const next = {
    ...scheme,
    placements: restoreOrder(
      [...scheme.placements, excluded.post],
      scheme.roadObjectExclusions!.placementOrder,
      (post) => post.id,
    ),
    roadLayout: {
      ...scheme.roadLayout,
      links: restoreOrder(
        [
          ...scheme.roadLayout.links,
          ...(scheme.roadLayout.detached?.some((item) => item.placementId === id)
            ? []
            : [excluded.link]),
        ],
        scheme.roadObjectExclusions!.linkOrder,
        (link) => link.placementId,
      ),
    },
    roadObjectExclusions: {
      ...scheme.roadObjectExclusions!,
      objects: scheme.roadObjectExclusions!.objects.filter((item) => item.post.id !== id),
    },
  }
  if (!next.roadObjectExclusions.objects.length) {
    const { roadObjectExclusions: _excluded, ...restored } = next
    void _excluded
    return checked(restored)
  }
  return checked(next)
}

function retainedOrder(
  previous: number[] | undefined,
  active: number[],
  excluded: number[],
): number[] {
  const retained = new Set([...active, ...excluded])
  return [...new Set([...(previous ?? []).filter((id) => retained.has(id)), ...active])]
}
function restoreOrder<T>(items: T[], order: number[], id: (item: T) => number): T[] {
  const ranks = new Map(order.map((value, index) => [value, index]))
  return items.sort(
    (a, b) => (ranks.get(id(a)) ?? order.length) - (ranks.get(id(b)) ?? order.length),
  )
}
