import type { Scheme } from './model'
import { schemeLayout } from './placement-workspace'
import { projectDraftSheet } from './draft-sheet'
import { branchPackingGeometry, drawSheet, SHEET_WIDTH } from './sheet-drawing'
import { roadAutomationBasis } from './road-automation-state'
import { postMetres } from './post-distance'
type Box = [number, number, number, number]
const GAP = 8
const BRANCH_SCALE = 0.6
const SHEET_MARGIN = 10
const sheetOptions = { signSizes: new Map(), catalogLabel: '', revisionLabel: '' }

/** Between obstacle edges the same horizontal obstacles constrain the free height. */
function fitBranchBox(
  width: number,
  height: number,
  preferredLeft: number,
  up: boolean,
  occupied: Box[],
): Box | undefined {
  const top = up ? 215 : 542
  const bottom = up ? 378 : 780
  const left = SHEET_MARGIN
  const right = SHEET_WIDTH - SHEET_MARGIN - width
  const obstacles = occupied
    .filter(([, y, , h]) => y + h + GAP > top && y - GAP < bottom)
    .sort((a, b) => (up ? b[1] + b[3] - a[1] - a[3] : a[1] - b[1]))
  const candidates = new Set([
    left,
    right,
    preferredLeft,
    ...obstacles.flatMap(([x, , w]) => [x - width - GAP, x + w + GAP]),
  ])
  for (const x of [...candidates]
    .filter((x) => x >= left && x <= right)
    .sort((a, b) => Math.abs(a - preferredLeft) - Math.abs(b - preferredLeft))) {
    let y = up ? bottom - height : top
    for (const [ox, oy, ow, oh] of obstacles) {
      if (x + width <= ox - GAP || x >= ox + ow + GAP) continue
      if (y + height > oy - GAP && y < oy + oh + GAP) y = up ? oy - GAP - height : oy + oh + GAP
    }
    if (y >= top && y + height <= bottom) return [x, y, width, height]
  }
}

/** Estimate the space needed beside each node using the same two bands and scaled extents
 * as the final drawing. The incoming row can use any width the branches do not need. */
function branchClearances(s: Scheme, boxes: ReturnType<typeof drawSheet>['objectBoxes']) {
  const extents = new Map(boxes.map((box) => [box.id, box.extent]))
  const occupied = new Map<number, Box[]>()
  const clearances = new Map<number, number>()
  for (const link of s.roadLayout.links) {
    const branch = link.branchPlacement
    const extent = extents.get(link.placementId)
    if (
      !extent ||
      !branch ||
      link.calculation?.ruleId !== 'project-road-layout-v1' ||
      link.calculation.state !== 'automatic'
    )
      continue
    const columns = occupied.get(link.nodeId) ?? []
    const ratio = BRANCH_SCALE / (branch.scale ?? 1)
    const fit = fitBranchBox(
      extent[2] * ratio,
      extent[3] * ratio,
      SHEET_MARGIN,
      branch.branch === 'up',
      columns,
    )
    if (!fit) continue
    columns.push(fit)
    occupied.set(link.nodeId, columns)
    clearances.set(
      link.nodeId,
      Math.max(clearances.get(link.nodeId) ?? 0, fit[0] - SHEET_MARGIN + fit[2] + GAP),
    )
  }
  return clearances
}

/** Conditional packing only: physical distances, codes, manual geometry and sources remain untouched. */
export function packRoadAutomation(s: Scheme): Scheme {
  const oldOffsets = s.roadLayout.automation!.nodeOffsets ?? []
  const oldPositions = s.roadLayout.automation!.layoutPositions ?? []
  const initialLayout = schemeLayout(s)
  const anchors = initialLayout.anchors
  const initial = drawSheet(projectDraftSheet(s), sheetOptions)
  const clearances = branchClearances(s, initial.objectBoxes)
  const positions = [...oldPositions]
  const offsets = [...oldOffsets]
  for (const approach of ['left', 'right'] as const) {
    const nodes = s.roadLayout.nodes.filter((n) => n.position.approach === approach)
    if (
      !nodes.length ||
      nodes.some(
        (n) =>
          n.sheetOffsetXSvg !== null &&
          !oldOffsets.some((o) => o.nodeId === n.id && o.offset === n.sheetOffsetXSvg),
      )
    )
      continue
    const incoming = s.placements.filter(
      (p) =>
        p.kind === 'sign-post' &&
        p.distance?.approach === approach &&
        p.side === (approach === 'left' ? 'down' : 'up') &&
        !s.roadLayout.links.some((l) => l.placementId === p.id && l.branchPlacement) &&
        (p.generatedByTemplate ||
          s.roadLayout.links.some(
            (l) =>
              l.placementId === p.id &&
              l.calculation?.ruleId === 'project-road-layout-v1' &&
              l.calculation.state === 'automatic',
          )),
    )
    const tokens = [
      ...incoming.map((post) => ({
        d:
          post.kind === 'sign-post' && post.distance
            ? (postMetres(post.distance, s.parameters.signDistancesMetres) ?? 0)
            : 0,
        post,
        node: undefined,
      })),
      ...nodes.map((node) => ({ d: node.position.metres, node, post: undefined })),
    ].sort((a, b) => a.d - b.d)
    const near = approach === 'left' ? anchors.L0 : anchors.E
    const available = approach === 'left' ? near - 5 : SHEET_WIDTH - 5 - near
    const gutter = (id: number) => clearances.get(id) ?? 0
    const wanted = nodes.reduce((sum, node) => sum + gutter(node.id), 0)
    let gutterFraction = 1
    let gap = GAP
    let chosen = 1
    for (const scale of [1, 0.85, 0.72, 0.6, 0.55, 0.5]) {
      const width = tokens.reduce(
        (sum, t) =>
          sum +
          (t.node
            ? 160
            : ((initial.objectBoxes.find((b) => b.id === t.post!.id)?.extent[2] ?? 80) /
                initialLayout.drawingScale(t.post!.id)) *
              scale),
        0,
      )
      chosen = scale
      gap = Math.min(GAP, Math.max(0, (available - width) / tokens.length))
      gutterFraction = wanted
        ? Math.min(1, Math.max(0, available - width - gap * tokens.length) / wanted)
        : 1
      if (gap === GAP && gutterFraction === 1) break
    }
    let cursor = near
    for (const token of tokens) {
      if (token.node) {
        const x = cursor + (approach === 'left' ? -1 : 1) * (80 + gap)
        const offset = x - anchors[token.node.position.from]
        s.roadLayout.nodes = s.roadLayout.nodes.map((n) =>
          n.id === token.node!.id ? { ...n, sheetOffsetXSvg: offset } : n,
        )
        const index = offsets.findIndex((o) => o.nodeId === token.node!.id)
        const value = { nodeId: token.node.id, offset }
        if (index < 0) offsets.push(value)
        else offsets[index] = value
        cursor +=
          (approach === 'left' ? -1 : 1) * (160 + gap + gutter(token.node.id) * gutterFraction)
        continue
      }
      const post = token.post!,
        box = initial.objectBoxes.find((b) => b.id === post.id)?.extent
      if (!box) continue
      const original = initialLayout.coordinates(post)
      const oldScale = initialLayout.drawingScale(post.id)
      const left = ((box[0] - original.x) / oldScale) * chosen,
        right = ((box[0] + box[2] - original.x) / oldScale) * chosen
      const x = approach === 'left' ? cursor - right : cursor - left
      const value = { placementId: post.id, x, y: original.y, scale: chosen },
        index = positions.findIndex((p) => p.placementId === post.id)
      if (index < 0) positions.push(value)
      else positions[index] = value
      cursor += (approach === 'left' ? -1 : 1) * ((box[2] / oldScale) * chosen + gap)
    }
  }
  s.roadLayout.automation!.layoutPositions = positions
  s.roadLayout.automation!.nodeOffsets = offsets
  for (const post of s.placements) {
    if (post.kind !== 'sign-post') continue
    const derivedEnd = s.roadLayout.links.find((link) => link.placementId === post.id)?.calculation
    const templateEnd = post.generatedByTemplate && /^post2:[LR]:end$/.test(post.templateSlot ?? '')
    if (
      !templateEnd &&
      !(
        derivedEnd?.ruleId === 'project-road-layout-v1' &&
        derivedEnd.slot === 'end' &&
        derivedEnd.state === 'automatic'
      )
    )
      continue
    const approach = templateEnd
      ? post.templateSlot!.startsWith('post2:L:')
        ? 'left'
        : 'right'
      : post.distance?.approach
    if (!approach) continue
    if (!s.roadLayout.nodes.some((node) => node.position.approach === approach)) continue
    const value = {
      placementId: post.id,
      x: approach === 'left' ? anchors.L0 - 110 : anchors.E + 110,
      y: post.side === 'up' ? 353 : 567,
      scale: 1,
    }
    const index = positions.findIndex((p) => p.placementId === post.id)
    if (index < 0) positions.push(value)
    else positions[index] = value
  }
  s = {
    ...s,
    roadLayout: {
      ...s.roadLayout,
      nodes: s.roadLayout.nodes.map((node) =>
        node.kind === 'terminal-tee' && node.sheetOffsetXSvg === null
          ? {
              ...node,
              sheetOffsetXSvg:
                (node.position.approach === 'left' ? 80 : 1560) - anchors[node.position.from],
            }
          : node,
      ),
    },
  }
  s.roadLayout.automation!.basis = roadAutomationBasis(s, s.roadLayout.automation!.profile)
  packBranchPosts(s)
  return s
}

function packBranchPosts(s: Scheme) {
  const sheet = projectDraftSheet(s)
  const nodes = new Map(sheet.roadSheet.nodes.map((node) => [node.id, node]))
  const targets = new Set(
    s.roadLayout.links
      .filter(
        (link) =>
          link.calculation?.ruleId === 'project-road-layout-v1' &&
          link.calculation.state === 'automatic' &&
          link.branchPlacement &&
          nodes.has(link.nodeId),
      )
      .map((link) => link.placementId),
  )
  if (!targets.size) return
  const drawing = branchPackingGeometry(sheet, sheetOptions)
  const extents = new Map(drawing.objectBoxes.map((item) => [item.id, item.extent]))
  const posts = new Map(sheet.placements.map((post) => [post.id, post]))
  const occupied = [
    ...drawing.obstacles,
    ...drawing.objectBoxes.filter((item) => !targets.has(item.id)).map((item) => item.extent),
  ]
  s.roadLayout.links = s.roadLayout.links.map((link) => {
    const branch = link.branchPlacement
    if (!branch || !targets.has(link.placementId)) return link
    const post = posts.get(link.placementId)!
    const node = nodes.get(link.nodeId)!
    const extent = extents.get(link.placementId)!
    const up = branch.branch === 'up'
    const scale = BRANCH_SCALE
    const ratio = scale / (branch.scale ?? 1)
    const dx = (extent[0] - post.x) * ratio
    const dy = (extent[1] - post.y) * ratio
    const width = extent[2] * ratio
    const preferredLeft =
      node.position.approach === 'left' ? node.x - 80 - GAP - width : node.x + 80 + GAP
    const fit = fitBranchBox(width, extent[3] * ratio, preferredLeft, up, occupied)
    occupied.push(fit ?? extent)
    if (!fit) return link
    return {
      ...link,
      branchPlacement: {
        ...branch,
        scale,
        acrossSvg: fit[0] - dx - node.x,
        alongSvg: (fit[1] - dy - 460) * (up ? -1 : 1),
      },
    }
  })
}
