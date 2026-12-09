import { describe, expect, it } from 'vitest'
import fixture from '../../../tests/fixtures/frozen/projects/project-v17-road-automation-b34.json?raw'
import { importSchemeJson, exportSchemeJson } from '../import'
import { prepareRoadAutomation, applyRoadAutomation } from '../../application/road-sheet-plan'
import { roadAutomationCurrent } from '../road-automation-state'
import { projectDraftSheet } from '../draft-sheet'
import { drawSheet, objectsOutside, overlappingPosts } from '../sheet-drawing'

const distances = [15, 29, 30, 80, 83, 99, 100, 101, 120, 199, 200, 299, 300, 301]
const sheetOptions = { signSizes: new Map(), catalogLabel: '', revisionLabel: '' }

function project(
  kind: 'junction' | 'terminal-tee',
  approach: 'left' | 'right',
  location: 'in' | 'out',
  metres: number,
) {
  const s = importSchemeJson(fixture).scheme
  s.source = { kind: 'created-in-editor' }
  s.placements = []
  s.nextPlacementId = 1
  delete s.roadObjectExclusions
  s.parameters.location = location
  Object.assign(s.parameters.signDistancesMetres, { n50: 50, n100: 100 })
  s.roadLayout = {
    nextNodeId: 2,
    links: [],
    nodes: [
      {
        id: 1,
        origin: 'manual',
        sheetOffsetXSvg: null,
        position:
          approach === 'left' ? { approach, from: 'L0', metres } : { approach, from: 'E', metres },
        ...(kind === 'junction'
          ? {
              kind,
              side: 'up',
              name: 'Учебная дорога',
              roadKind: 'road',
              sideWarningRequested: true,
            }
          : { kind, branchNames: { up: 'Учебная А', down: 'Учебная Б' } }),
      },
    ],
  }
  return s
}

for (const kind of ['junction', 'terminal-tee'] as const)
  for (const approach of ['left', 'right'] as const)
    for (const location of ['in', 'out'] as const)
      describe(`full plan ${kind}/${approach}/${location}`, () => {
        it.each(distances)('fits the applied and reopened sheet at %i m', (metres) => {
          const s = project(kind, approach, location, metres)
          const plan = prepareRoadAutomation(s)
          const inside = metres <= (location === 'in' ? 100 : 300)
          expect(plan.rows.length > 0).toBe(inside)
          const applied = applyRoadAutomation(s, plan)
          const reopened = importSchemeJson(exportSchemeJson(applied)).scheme
          expect(reopened).toEqual(applied)
          expect(roadAutomationCurrent(reopened)).toBe(true)
          const sheet = projectDraftSheet(reopened)
          expect(sheet.roadSheet.nodes).toHaveLength(inside ? 1 : 0)
          const drawing = drawSheet(sheet, sheetOptions)
          expect(drawing.roadProblems ?? []).toEqual([])
          expect(objectsOutside(drawing)).toEqual([])
          expect(overlappingPosts(drawing)).toEqual([])
          // A branch caption or leader may collide even when both sign symbols fit.
          for (const post of drawing.objectBoxes.filter(
            (item) => item.roadBranchNodeId !== undefined,
          )) {
            const [x, y, w, h] = post.extent
            const axis = sheet.roadSheet.anchors.AX
            if (approach === 'left') expect(x + w).toBeLessThan(axis)
            else expect(x).toBeGreaterThan(axis)
            expect(
              drawing.objectBoxes
                .filter((other) => {
                  const [ox, oy, ow, oh] = other.extent
                  return (
                    other.id !== post.id && x < ox + ow && ox < x + w && y < oy + oh && oy < y + h
                  )
                })
                .map((other) => other.id),
            ).toEqual([])
          }
          expect(
            prepareRoadAutomation(reopened).rows.every((row) => row.kind === 'unchanged'),
          ).toBe(true)
        })
      })

it('offers to update the default branch placement saved by 0.3.0 at the 300 m limit', () => {
  const s = project('junction', 'right', 'out', 300)
  const saved = applyRoadAutomation(s, prepareRoadAutomation(s))
  const side = saved.roadLayout.links.find((link) => link.branchPlacement)!
  side.branchPlacement = { branch: 'up', alongSvg: 110, acrossSvg: 150, rotation: 90 }
  expect(roadAutomationCurrent(saved)).toBe(true)
  expect(objectsOutside(drawSheet(projectDraftSheet(saved), sheetOptions))).toContain(
    side.placementId,
  )
  const plan = prepareRoadAutomation(saved)
  expect(plan.rows.find((row) => row.id === side.placementId)?.kind).toBe('update')
  const applied = applyRoadAutomation(saved, plan)
  expect(objectsOutside(drawSheet(projectDraftSheet(applied), sheetOptions))).toEqual([])
})
