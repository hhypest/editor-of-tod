import type { RoadNode, RoadLayout, RoadObjectLink } from './road-layout'
import type { PostScale } from './post-distance'
import type { ZoneAnchors } from './zone-geometry'
import { SHEET_WIDTH } from './sheet-space'
import { decimalComma } from './number-format'
export type RoadSheetNode = RoadNode & { x: number; coordinateOverflow: boolean }
export type RoadSheet = { nodes: RoadSheetNode[]; anchors: ZoneAnchors }
/** D2: use the L0/E origin, never a work-front anchor or an inverted pixel-to-metre value. */
export function projectRoadSheet(
  nodes: readonly RoadNode[],
  anchors: ZoneAnchors,
  scale: Pick<PostScale, 'x'>,
): RoadSheet {
  return {
    anchors: { ...anchors },
    nodes: nodes.map((node) => {
      const x =
        node.sheetOffsetXSvg === null
          ? anchors[node.position.from] +
            scale.x(node.position.approach, node.position.metres) -
            scale.x(node.position.approach, 0)
          : anchors[node.position.from] + node.sheetOffsetXSvg
      return {
        ...node,
        position: { ...node.position },
        ...(node.kind === 'terminal-tee' ? { branchNames: { ...node.branchNames } } : {}),
        // Non-finite extrapolation cannot be sent to SVG. Keep it visibly outside, with a blocker.
        x: Number.isFinite(x)
          ? x
          : node.position.approach === 'left'
            ? -SHEET_WIDTH
            : SHEET_WIDTH * 2,
        coordinateOverflow: !Number.isFinite(x),
      }
    }),
  }
}

export function branchPostPositions(layout: RoadLayout, nodes: readonly RoadSheetNode[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return new Map(
    layout.links.flatMap((link) => {
      const branch = link.branchPlacement,
        node = byId.get(link.nodeId)
      return branch && node
        ? [
            [
              link.placementId,
              {
                x: node.x + branch.acrossSvg,
                y: 460 + (branch.branch === 'up' ? -1 : 1) * branch.alongSvg,
                rotation: branch.rotation,
                nodeId: link.nodeId,
                link,
              },
            ] as const,
          ]
        : []
    }),
  )
}

export function branchInstallationCaption(link: RoadObjectLink): string | null {
  if (!link.installation) return null
  return `${decimalComma(link.installation.metres)} м от ${link.installation.from === 'node-axis' ? 'оси узла' : link.installation.from}`
}
