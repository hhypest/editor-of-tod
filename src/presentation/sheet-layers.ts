import type { Scheme } from '../domain/model'

export const layerNames = {
  signs: 'Знаки',
  cones: 'Конусы',
  dimensions: 'Размеры',
  notes: 'Надписи',
} as const
export type SheetLayer = keyof typeof layerNames
export type SheetLayers = Record<SheetLayer, { visible: boolean; locked: boolean }>
export function initialSheetLayers(): SheetLayers {
  return {
    signs: { visible: true, locked: false },
    cones: { visible: true, locked: false },
    dimensions: { visible: true, locked: false },
    notes: { visible: true, locked: false },
  }
}
type Placement = Scheme['placements'][number]
export function placementLayer(
  p: Pick<Placement, 'kind'> & { elementKind?: string },
): SheetLayer | undefined {
  if (p.kind === 'sign-post') return 'signs'
  if (p.elementKind === 'cone') return 'cones'
  if (p.elementKind === 'text') return 'notes'
}
export function layerEditable(layers?: SheetLayers, layer?: SheetLayer): boolean {
  return !layers || !layer || (layers[layer].visible && !layers[layer].locked)
}

/** A parameter edit can also rebuild placements; compare the actual proposed result. */
export function lockedLayerChange(
  before: Scheme,
  after: Scheme,
  layers: SheetLayers,
): string | undefined {
  if (
    layers.dimensions.locked &&
    (before.template.code !== after.template.code ||
      JSON.stringify(before.parameters.workZones) !== JSON.stringify(after.parameters.workZones))
  )
    return layerNames.dimensions
  if (
    layers.notes.locked &&
    JSON.stringify(before.parameters.directions) !== JSON.stringify(after.parameters.directions)
  )
    return layerNames.notes
  for (const layer of ['signs', 'cones', 'notes'] as const) {
    if (!layers[layer].locked) continue
    const objects = (s: Scheme) => s.placements.filter((p) => placementLayer(p) === layer)
    if (JSON.stringify(objects(before)) !== JSON.stringify(objects(after))) return layerNames[layer]
  }
}
