/** Условные координаты альбомного листа A4, общие для поля и вывода. */
export const SHEET_WIDTH = 1680
export const SHEET_HEIGHT = 1188
export const ROAD_TOP = 380
export const ROAD_BOTTOM = 540

/** Finite guide in drawing units. The other axis ranges from start to end. */
export type SheetGuide = {
  axis: 'x' | 'y'
  value: number
  start: number
  end: number
  label: string
}
