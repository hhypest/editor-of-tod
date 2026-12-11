import { describe, it, expect } from 'vitest'
import fullPlan from '../../../tests/fixtures/frozen/projects/project-v17-road-automation-b34.json?raw'
import legacy from '../../../tests/fixtures/manual-v1.json?raw'
import { importSchemeJson, exportSchemeJson } from '../import'
import { applyPlacementGroup } from '../placement-groups'
import { schemeLayout } from '../placement-workspace'
import { startHistory, recordEdit, undoEdit, redoEdit } from '../edit-history'

function project() {
  const scheme = importSchemeJson(legacy).scheme
  const post = scheme.placements.find((p) => p.kind === 'sign-post')!
  post.templateSlot = 'test:main'
  post.distance = { by: 'marker', approach: 'left', marker: 'd300' }
  scheme.placements.push({
    ...post,
    id: 3,
    templateSlot: undefined,
    distance: { by: 'metres', approach: 'right', metres: 0 },
    side: 'up',
    stand: 'right',
  })
  scheme.nextPlacementId = 8
  return { scheme, post }
}
describe('placement groups', () => {
  it('creates independent manual copies in selection order, preserves pins and allocates from the project counter', () => {
    const { scheme } = project()
    scheme.signImages.revisions['1.25'] = 3
    const saved = exportSchemeJson(scheme)
    const result = applyPlacementGroup(scheme, [2, 1, 2], 'copy')
    expect(exportSchemeJson(scheme)).toBe(saved)
    expect(result.placements.map((p) => p.id)).toEqual([1, 2, 3, 8, 9])
    expect(result.placements[3]).toMatchObject({
      kind: 'element',
      text: 'Ручная правка',
      id: 8,
      generatedByTemplate: false,
      position: { ySvg: 621 },
    })
    expect(result.placements[4]).toMatchObject({
      id: 9,
      generatedByTemplate: false,
      distance: { by: 'marker', approach: 'left', marker: 'd300' },
    })
    expect(result.placements[4]?.templateSlot).toBeUndefined()
    expect(result.nextPlacementId).toBe(10)
    expect(result.signImages).toEqual(scheme.signImages)
    expect(importSchemeJson(exportSchemeJson(result)).scheme).toEqual(result)
  })
  it('repeats marker and own zero on opposite approaches as a single undoable edit', () => {
    const { scheme, post } = project()
    const result = applyPlacementGroup(scheme, [1, 3], 'opposite')
    expect(result.placements.slice(3)).toMatchObject([
      {
        id: 8,
        side: 'up',
        stand: 'right',
        signIds: post.signIds,
        distance: { by: 'marker', approach: 'right', marker: 'd300' },
        position: { anchor: 'E', offsetXSvg: 520, offsetYSvg: -12 },
      },
      {
        id: 9,
        side: 'down',
        stand: 'left',
        distance: { by: 'metres', approach: 'left', metres: 0 },
      },
    ])
    const h = recordEdit(startHistory(scheme), result)
    expect(undoEdit(h).present).toBe(scheme)
    expect(redoEdit(undoEdit(h)).present).toBe(result)
    expect(result.roadLayout).toEqual(scheme.roadLayout)
  })
  it('uses the first selected pole for the row and keeps distances and X coordinates', () => {
    const { scheme } = project()
    const result = applyPlacementGroup(scheme, [3, 1], 'align')
    const before = schemeLayout(scheme),
      after = schemeLayout(result)
    const reference = before.coordinates(scheme.placements[2]!)
    expect(after.coordinates(result.placements[0]!)).toEqual({
      x: before.coordinates(scheme.placements[0]!).x,
      y: reference.y,
    })
    expect(result.placements[2]).toEqual(scheme.placements[2])
    expect(result.placements[0]).toMatchObject({
      generatedByTemplate: false,
      templateSlot: 'test:main',
      distance: { by: 'marker', approach: 'left', marker: 'd300' },
    })
    expect(applyPlacementGroup(result, [1, 3], 'align')).toBe(result)
  })
  it('copies a branch pose without attributing the original installation to the new post', () => {
    const { scheme, post } = project()
    scheme.roadLayout = {
      nextNodeId: 2,
      nodes: [
        {
          id: 1,
          kind: 'junction',
          origin: 'manual',
          position: { from: 'L0', approach: 'left', metres: 120 },
          sheetOffsetXSvg: -250,
          side: 'down',
          roadKind: 'road',
          name: 'Учебная ветвь',
          sideWarningRequested: false,
        },
      ],
      links: [
        {
          placementId: 1,
          nodeId: 1,
          role: 'side-warning',
          origin: 'manual',
          installation: { from: 'L0', metres: 45 },
          branchPlacement: { branch: 'down', alongSvg: 151, acrossSvg: 190, rotation: 90 },
        },
      ],
    }
    const result = applyPlacementGroup(scheme, [1], 'copy')
    expect(result.roadLayout.links[1]).toEqual({
      ...scheme.roadLayout.links[0],
      placementId: 8,
      installation: null,
      branchPlacement: { branch: 'down', alongSvg: 135, acrossSvg: 190, rotation: 90 },
    })
    expect(result.placements.at(-1)).toMatchObject({
      position: post.position,
      distance: post.distance,
    })
    expect(importSchemeJson(exportSchemeJson(result)).scheme.roadLayout).toEqual(result.roadLayout)
    expect(() => applyPlacementGroup(scheme, [3, 1], 'opposite')).toThrow('основной дороги')
    // Aligning this branch post with the upper main-road post would cross its branch axis.
    scheme.placements.push({ ...post, id: 4 })
    const before = exportSchemeJson(scheme)
    expect(() => applyPlacementGroup(scheme, [3, 4, 1], 'align')).toThrow('ось')
    expect(exportSchemeJson(scheme)).toBe(before)
    expect(scheme.nextPlacementId).toBe(8)
  })
  it('keeps the full-plan receipt, excluded posts and original ownership when copying packed and branch posts', () => {
    const source = importSchemeJson(fullPlan).scheme
    const receipt = source.roadLayout.automation!
    const linked = source.roadLayout.links.find(
      (link) => link.branchPlacement && link.calculation?.state === 'automatic',
    )!
    const packed = receipt.layoutPositions![0]!
    const next = applyPlacementGroup(source, [packed.placementId, linked.placementId], 'copy')
    const reopened = importSchemeJson(exportSchemeJson(next)).scheme
    expect(reopened.roadObjectExclusions).toEqual(source.roadObjectExclusions)
    expect(reopened.roadLayout.automation).toEqual(receipt)
    expect(reopened.placements.slice(0, source.placements.length)).toEqual(source.placements)
    expect(
      reopened.roadLayout.links.find((link) => link.placementId === source.nextPlacementId + 1),
    ).toMatchObject({
      nodeId: linked.nodeId,
      role: linked.role,
      origin: 'manual',
      installation: null,
      branchPlacement: { rotation: linked.branchPlacement!.rotation },
    })
    expect(
      reopened.roadLayout.links
        .filter((link) => link.placementId >= source.nextPlacementId)
        .every((link) => !link.calculation),
    ).toBe(true)
    const mirror = applyPlacementGroup(source, [packed.placementId], 'opposite')
    expect(mirror.roadLayout.links).toEqual(source.roadLayout.links)
    expect(mirror.roadLayout.automation).toEqual(receipt)
    const from = source.placements.find((p) => p.id === packed.placementId)!
    const to = mirror.placements.at(-1)!
    if (from.kind !== 'sign-post' || to.kind !== 'sign-post')
      throw new Error('Expected two sign posts')
    expect(to.distance).toEqual({
      ...from.distance,
      approach: from.distance!.approach === 'left' ? 'right' : 'left',
    })
  })
  it('rejects stale IDs, mixed rows and unresolved distance without applying a partial operation', () => {
    const { scheme, post } = project()
    scheme.parameters.signDistancesMetres.d300 = null
    const saved = exportSchemeJson(scheme)
    expect(() => applyPlacementGroup(scheme, [3, 1], 'opposite')).toThrow('расстоянием')
    expect(() => applyPlacementGroup(scheme, [1, 2], 'align')).toThrow('стоек')
    expect(() => applyPlacementGroup(scheme, [3, 22], 'copy')).toThrow('удалён')
    expect(exportSchemeJson(scheme)).toBe(saved)
    post.distance = null
    expect(() => applyPlacementGroup(scheme, [1], 'opposite')).toThrow('расстоянием')
  })
})
