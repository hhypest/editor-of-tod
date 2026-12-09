/** Exact quarter turns, including the complete annotation extent. */
export function rotatePostBox(
  box: [number, number, number, number],
  cx: number,
  cy: number,
  rotation: 0 | 90 | 180 | 270,
  scale = 1,
): [number, number, number, number] {
  const points = [
    [box[0], box[1]],
    [box[0] + box[2], box[1]],
    [box[0], box[1] + box[3]],
    [box[0] + box[2], box[1] + box[3]],
  ].map(([x, y]) => {
    const dx = (x! - cx) * scale,
      dy = (y! - cy) * scale
    const [rx, ry] =
      rotation === 90
        ? [-dy, dx]
        : rotation === 180
          ? [-dx, -dy]
          : rotation === 270
            ? [dy, -dx]
            : [dx, dy]
    return [cx + rx!, cy + ry!] as const
  })
  const xs = points.map(([x]) => x),
    ys = points.map(([, y]) => y)
  const left = Math.min(...xs),
    top = Math.min(...ys)
  return [left, top, Math.max(...xs) - left, Math.max(...ys) - top]
}
