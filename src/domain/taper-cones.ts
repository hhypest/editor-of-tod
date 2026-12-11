import type { Scheme } from './model'
import { zoneAnchors } from './zone-geometry'
import { schemeSchema } from './project-schema'

type Placement = Scheme['placements'][number]
const prefix = 'taper-cones:'
export const taperDrawing = { edgeY: 512, zoneY: 466, width: 12, height: 13.6, baseline: 6.5 }

export function taperConeRow(p: Placement): 'L0' | 'Z1' | undefined {
  if (p.kind !== 'element' || p.elementKind !== 'cone') return
  const match = /^taper-cones:(L0|Z1):\d+$/.exec(p.templateSlot ?? '')
  return match?.[1] as 'L0' | 'Z1' | undefined
}

export function isTaperCone(p: Placement): boolean {
  return taperConeRow(p) !== undefined
}

/** Шаг задаётся в метрах вдоль отвода. На лист переносится доля его проектной длины. */
export function placeTaperCones(scheme: Scheme, step: number): Scheme {
  if (!Number.isFinite(step) || step <= 0)
    throw new Error('Введите положительный шаг конусов в метрах.')
  const zone = scheme.parameters.workZones[scheme.template.code]
  if (!zone) throw new Error('На этапе 2 задайте длину отвода.')
  const length = zone.taperMetres
  const anchors = zoneAnchors(
    scheme.template.code,
    zone,
    scheme.parameters.regulation.mode === 'signs',
  )
  const intervals = Math.max(1, Math.ceil(Number((zone.taperMetres / step).toPrecision(14))))
  const two = scheme.template.code === 'b33'
  const other = scheme.placements.filter((p) => !isTaperCone(p))
  if (
    other.length +
      (scheme.roadObjectExclusions?.objects.length ?? 0) +
      (intervals + 1) * (two ? 2 : 1) >
    2000
  )
    throw new Error('С этим шагом проект превысит предел в 2000 объектов. Увеличьте шаг.')
  const existing = new Map(scheme.placements.filter(isTaperCone).map((p) => [p.templateSlot, p.id]))
  let nextId = scheme.nextPlacementId
  const cones: Placement[] = []
  function addRow(anchor: 'L0' | 'Z1', endX: number, startY: number, endY: number) {
    for (let i = 0; i <= intervals; i++) {
      const fraction = i === intervals ? 1 : (i * step) / length
      const slot = prefix + anchor + ':' + i
      cones.push({
        kind: 'element',
        elementKind: 'cone',
        generatedByTemplate: false,
        templateSlot: slot,
        id: existing.get(slot) ?? nextId++,
        position: {
          anchor,
          offsetXSvg: (endX - anchors[anchor]) * fraction - taperDrawing.width / 2,
          ySvg: startY + (endY - startY) * fraction - taperDrawing.baseline,
        },
        sizeSvg: { width: taperDrawing.width, height: taperDrawing.height },
        text: null,
        fontSizeSvg: null,
        bold: false,
      })
    }
  }
  addRow('L0', anchors.L1, taperDrawing.edgeY, taperDrawing.zoneY)
  if (two) addRow('Z1', anchors.E, taperDrawing.zoneY, taperDrawing.edgeY)
  const replacement = new Map(cones.map((cone) => [cone.id, cone]))
  const placements = scheme.placements.flatMap((p) => {
    if (!isTaperCone(p)) return [p]
    const cone = replacement.get(p.id)
    replacement.delete(p.id)
    return cone ? [cone] : []
  })
  placements.push(...replacement.values())
  const retained = new Set(placements.map((p) => p.id))
  if (scheme.roadLayout.links.some((link) => !retained.has(link.placementId)))
    throw new Error('В заменяемом ряду есть конус, связанный с узлом. Сначала снимите его связь.')
  const result = schemeSchema.parse({ ...scheme, placements, nextPlacementId: nextId })
  return JSON.stringify(scheme.placements) === JSON.stringify(result.placements) ? scheme : result
}
