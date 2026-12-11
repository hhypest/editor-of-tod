import type { Scheme } from '../domain/model'
import { movePlacement } from '../domain/placement-workspace'
import {
  overlappingPosts,
  SHEET_HEIGHT,
  SHEET_WIDTH,
  type SheetGuide,
  type SheetDrawing,
} from '../domain/sheet'

type Placement = Scheme['placements'][number]
type Box = SheetDrawing['objectBoxes'][number]['extent']
type Point = { x: number; y: number }

/** A measured main-road post uses the distance scale for horizontal edits (ADR-0008). */
export function canShiftDrawingX(scheme: Scheme, placement: Placement): boolean {
  return (
    placement.kind !== 'sign-post' ||
    !placement.distance ||
    scheme.roadLayout.links.some(
      (link) => link.placementId === placement.id && link.branchPlacement,
    ) ||
    !!scheme.roadLayout.detached?.some((item) => item.placementId === placement.id) ||
    !!scheme.roadLayout.automation?.layoutPositions?.some(
      (item) => item.placementId === placement.id,
    )
  )
}

export function snapMovement(
  origin: Point,
  delta: Point,
  guides: SheetGuide[],
  zoom: number,
  allowX: boolean,
) {
  const offset = { ...delta }
  const active: SheetGuide[] = []
  const point = { x: origin.x + delta.x, y: origin.y + delta.y }
  // Six screen pixels at every zoom; the keyboard retains exact single-unit moves.
  for (const axis of ['x', 'y'] as const) {
    if (!delta[axis] || (axis === 'x' && !allowX)) continue
    const cross = axis === 'x' ? 'y' : 'x'
    let nearest: SheetGuide | undefined
    let best = 6 / zoom
    for (const guide of guides) {
      if (guide.axis !== axis || point[cross] < guide.start || point[cross] > guide.end) continue
      const distance = Math.abs(point[axis] - guide.value)
      if (distance > best || (nearest && distance === best)) continue
      nearest = guide
      best = distance
    }
    if (nearest) {
      active.push(nearest)
      offset[axis] = nearest.value - origin[axis]
    }
  }
  // At a junction the two finite edge segments can nearly meet without intersecting.
  // Keep the nearer guide when snapping both axes would land outside either segment.
  const [vertical, horizontal] = active
  if (
    vertical &&
    horizontal &&
    (horizontal.value < vertical.start ||
      horizontal.value > vertical.end ||
      vertical.value < horizontal.start ||
      vertical.value > horizontal.end)
  ) {
    const drop =
      Math.abs(vertical.value - point.x) <= Math.abs(horizontal.value - point.y)
        ? horizontal
        : vertical
    offset[drop.axis] = delta[drop.axis]
    return { offset, active: active.filter((guide) => guide !== drop) }
  }
  return { offset, active }
}

const gap = 4
function fitsAt(x: number, y: number, width: number, height: number, obstacles: Box[]) {
  return (
    x >= 0 &&
    y >= 0 &&
    x + width <= SHEET_WIDTH &&
    y + height <= SHEET_HEIGHT &&
    obstacles.every(
      ([left, top, w, h]) =>
        x + width + gap <= left ||
        left + w + gap <= x ||
        y + height + gap <= top ||
        top + h + gap <= y,
    )
  )
}

// Closest free rectangle in the original half of the sheet. Test obstacle boundaries
// instead of walking a pixel grid, including narrow gaps and the page boundary.
function freePosition([x, y, w, h]: Box, obstacles: Box[], allowX: boolean): Point | null {
  const xs = new Set([x])
  if (allowX) {
    xs.add(0)
    xs.add(SHEET_WIDTH - w)
    for (const [left, , width] of obstacles) {
      xs.add(left - w - gap)
      xs.add(left + width + gap)
    }
  }
  let best: Point | null = null
  let bestDistance = Infinity
  const above = y + h / 2 < 460
  for (const left of xs) {
    if (left < 0 || left + w > SHEET_WIDTH || Math.abs(left - x) >= bestDistance) continue
    const column = obstacles.filter(([bx, , bw]) => bx < left + w + gap && left < bx + bw + gap)
    const ys = new Set([y, 0, SHEET_HEIGHT - h])
    for (const [, top, , height] of column) {
      ys.add(top - h - gap)
      ys.add(top + height + gap)
    }
    for (const top of ys) {
      const candidateAbove = top + h / 2 < 460
      const distance = Math.hypot(left - x, top - y)
      if (distance >= bestDistance || candidateAbove !== above || !fitsAt(left, top, w, h, column))
        continue
      best = { x: left - x, y: top - y }
      bestDistance = distance
    }
  }
  return best
}

export function separateSheetPosts(
  scheme: Scheme,
  initial: SheetDrawing,
  fixed: Box[],
  render: (s: Scheme) => SheetDrawing,
) {
  let result = scheme
  let drawing = initial
  let ids = new Set(overlappingPosts(initial).flat())
  // Keep the earlier post where possible. If a later post cannot move, try its neighbour.
  for (const placement of [...scheme.placements].reverse()) {
    if (!ids.has(placement.id)) continue
    const object = drawing.objectBoxes.find((item) => item.id === placement.id)!
    const obstacles = [
      ...fixed,
      ...drawing.objectBoxes.filter((item) => item.id !== object.id).map((item) => item.extent),
    ]
    const delta = freePosition(object.extent, obstacles, canShiftDrawingX(result, placement))
    if (!delta) continue
    let next: Scheme
    try {
      next = movePlacement(result, object.id, delta.x, delta.y)
    } catch {
      // The project's conditional coordinate limits or branch end may prevent this move.
      continue
    }
    const candidate = render(next)
    const moved = candidate.objectBoxes.find((item) => item.id === object.id)!
    if (
      !fitsAt(...moved.extent, obstacles) ||
      candidate.roadProblems?.some((problem) => problem.objectIds.includes(object.id))
    )
      continue
    result = next
    drawing = candidate
    ids = new Set(overlappingPosts(drawing).flat())
  }
  return result
}
