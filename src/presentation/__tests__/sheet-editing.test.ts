import { describe, it, expect } from 'vitest'
import legacy from '../../../tests/fixtures/manual-v1.json?raw'
import { importSchemeJson, exportSchemeJson } from '../../domain/import'
import type { Scheme } from '../../domain/model'
import {
  drawSheet,
  projectDraftSheet,
  overlappingPosts,
  objectsOutside,
  sheetEditorGeometry,
  SHEET_WIDTH,
  SHEET_HEIGHT,
} from '../../domain/sheet'
import { sheetOptions } from '../sheet-options'
import { snapMovement, separateSheetPosts, canShiftDrawingX } from '../sheet-editing'

const opts = sheetOptions(new Map(), null, null, false)
const render = (scheme: Scheme) => drawSheet(projectDraftSheet(scheme), opts)
describe('sheet guides and placement', () => {
  const base = importSchemeJson(legacy).scheme
  const projection = projectDraftSheet(base)
  const { guides } = sheetEditorGeometry(projection, opts)
  it.each(Object.entries(projection.anchors))(
    'snaps to %s at different zoom levels',
    (label, value) => {
      for (const zoom of [0.35, 0.5, 1]) {
        const move = snapMovement(
          { x: value - 30, y: 600 },
          { x: 30 + 5 / zoom, y: 0 },
          guides,
          zoom,
          true,
        )
        expect(move.offset).toEqual({ x: 30, y: 0 })
        expect(move.active.map((g) => g.label)).toEqual([label])
      }
    },
  )
  it('only snaps a moving axis within six screen pixels and along a drawn edge', () => {
    for (const edge of [401.5, 518.5]) {
      const move = (x: number, dy: number) =>
        snapMovement({ x, y: edge - 20 }, { x: 0, y: dy }, guides, 1, true)
      expect(move(200, 24).offset.y).toBe(20)
      expect(move(200, 27).active).toEqual([])
      expect(move(-20, 24).active).toEqual([])
      expect(move(200, 0).active).toEqual([])
    }
    const corner = snapMovement(
      { x: 8, y: 8 },
      { x: 2, y: 2 },
      [
        { axis: 'x', value: 11, start: 0, end: 10, label: 'vertical' },
        { axis: 'y', value: 12, start: 0, end: 10, label: 'horizontal' },
      ],
      1,
      true,
    )
    expect(corner.active.map((line) => line.label)).toEqual(['vertical'])
    expect(corner.offset).toEqual({ x: 3, y: 2 })
    expect(canShiftDrawingX(base, base.placements[0]!)).toBe(false)
    expect(snapMovement({ x: 530, y: 600 }, { x: 12, y: 0 }, guides, 1, false).active).toEqual([])
  })
  it('uses the visible edges around a junction and preserves a rotated branch post installation', () => {
    const s = structuredClone(base)
    s.roadLayout.nodes = [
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
    ]
    s.roadLayout.nextNodeId = 2
    const post = s.placements.find((p) => p.kind === 'sign-post')!
    s.placements = [post, { ...structuredClone(post), id: 3 }]
    s.nextPlacementId = 4
    s.roadLayout.links = s.placements.map((p) => ({
      placementId: p.id,
      nodeId: 1,
      role: 'side-warning',
      origin: 'manual',
      installation: { from: 'L0', metres: 45 },
      branchPlacement: { branch: 'down', rotation: 90, alongSvg: 151, acrossSvg: 190 },
    }))
    const sheet = projectDraftSheet(s)
    const x = sheet.roadSheet.nodes[0]!.x
    const { drawing, guides: roadGuides, obstacles } = sheetEditorGeometry(sheet, opts)
    expect(snapMovement({ x, y: 500 }, { x: 0, y: 20 }, roadGuides, 1, true).active).toEqual([])
    expect(
      snapMovement({ x: x - 70, y: 600 }, { x: 10, y: 0 }, roadGuides, 1, true).active[0]?.label,
    ).toBe('Кромка проезжей части')
    expect(overlappingPosts(drawing)).toHaveLength(1)
    const placed = separateSheetPosts(s, drawing, obstacles, render)
    const result = importSchemeJson(exportSchemeJson(placed)).scheme
    expect(overlappingPosts(render(result))).toEqual([])
    expect(result.placements).toMatchObject(
      s.placements.map((p) => ({ id: p.id, position: p.position, distance: post.distance })),
    )
    for (const link of result.roadLayout.links) {
      expect(link.installation).toEqual({ from: 'L0', metres: 45 })
      expect(link.branchPlacement).toMatchObject({ branch: 'down', rotation: 90 })
    }
  })
  it('resolves a cluster around a fixed annotation without moving the label', () => {
    const source = structuredClone(base)
    const post = source.placements.find((p) => p.kind === 'sign-post')!
    post.distance = null
    post.position = { anchor: 'abs', offsetXSvg: 790, offsetYSvg: 0 }
    const label = source.placements.find((p) => p.kind === 'element')!
    source.placements = [label, ...[1, 3, 4, 5].map((id) => ({ ...structuredClone(post), id }))]
    source.nextPlacementId = 6
    expect(overlappingPosts(render(source))).toHaveLength(6)
    const next = separateSheetPosts(
      source,
      render(source),
      sheetEditorGeometry(projectDraftSheet(source), opts).obstacles,
      render,
    )
    expect(overlappingPosts(render(next))).toEqual([])
    expect(objectsOutside(render(next))).toEqual([])
    expect(next.placements[0]).toEqual(label)
    expect(next.placements.map((p) => p.id)).toEqual([2, 1, 3, 4, 5])
  })
  it('separates coincident measured posts, preserving markers, order and other elements', () => {
    const source = structuredClone(base)
    const post = source.placements.find((p) => p.kind === 'sign-post')!
    post.distance = { by: 'marker', approach: 'left', marker: 'd50' }
    source.parameters.signDistancesMetres.d50 = 30
    source.placements.push({ ...structuredClone(post), id: 3 })
    source.nextPlacementId = 4
    const saved = exportSchemeJson(source)
    const fixed = sheetEditorGeometry(projectDraftSheet(source), opts).obstacles
    expect(overlappingPosts(render(source))).toHaveLength(1)
    const result = separateSheetPosts(source, render(source), fixed, render)
    expect(exportSchemeJson(source)).toBe(saved)
    const reopened = importSchemeJson(exportSchemeJson(result)).scheme
    expect(overlappingPosts(render(reopened))).toEqual([])
    expect(objectsOutside(render(reopened))).toEqual([])
    expect(reopened.placements[0]).toEqual(post)
    expect(reopened.placements[1]).toEqual(source.placements[1])
    for (const item of reopened.placements.filter((p) => p.kind === 'sign-post')) {
      expect(item.distance).toEqual({ by: 'marker', approach: 'left', marker: 'd50' })
      expect(item.position.offsetXSvg).toBe(post.position.offsetXSvg)
    }
    expect(separateSheetPosts(reopened, render(reopened), fixed, render)).toBe(reopened)
    expect(
      separateSheetPosts(source, render(source), [[0, 0, SHEET_WIDTH, SHEET_HEIGHT]], render),
    ).toBe(source)
  })
})
