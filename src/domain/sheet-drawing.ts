import { taperDrawing } from './taper-cones'
import { drawRoadSheet, roadObjectProblems, type RoadSheetProblem } from './road-sheet'
import { rotatePostBox } from './branch-post-geometry'
import { decimalComma } from './number-format'
import { drawnSignBase, isPlate, postColumns, signImageCode } from './sign-code'
// Preserve the drawing API while code interpretation lives independently of the drawing.
export {
  drawableWithoutImage,
  drawnSignBase,
  postColumns,
  signImageCode,
  ZONE_PLATE,
} from './sign-code'
import { responsibleLine } from './title-block'
import type { DraftSheet } from './draft-sheet'

/**
 * Векторный лист A4 (альбомная ориентация) в координатах рабочей области 1680 × 1188.
 * Функция только раскладывает применённые данные проекта: она не выбирает знаки и
 * не проверяет нормативную применимость расстановки.
 */
import { SHEET_WIDTH, SHEET_HEIGHT, ROAD_TOP, ROAD_BOTTOM, type SheetGuide } from './sheet-space'
export { SHEET_WIDTH, SHEET_HEIGHT } from './sheet-space'

/** Верх и низ проезжей части, линия ограждения зоны и кромка полосы (как в рабочей области). */
const CARRIAGEWAY_BOTTOM = 520
const { zoneY: ZONE_LINE, edgeY: LANE_EDGE } = taperDrawing
const DIMENSION_Y = 722
const SIGN_HEIGHT = 38
const POLE_BAR = 11
const SIGN_GAP = 2.5

export type SignSize = { width: number; height: number }

import type { SheetNode } from './sheet-nodes'
export type { SheetNode } from './sheet-nodes'

export type SheetDrawing = {
  nodes: SheetNode[]
  /** Габариты объектов составителя: для проверок перед печатью и выделения. */
  objectBoxes: Array<{
    id: number
    kind: 'sign-post' | 'element'
    /** Знаки стойки или сам элемент: по ним проверяется перекрытие стоек. */
    box: [number, number, number, number]
    /** Всё, что рисует объект, включая выноску и подпись расстояния: для проверки границ листа. */
    extent: [number, number, number, number]
    roadBranchNodeId?: number
  }>
  /** Коды знаков, для которых нужен PNG (после подстановки имени из архива). */
  signCodes: string[]
  /** Блоки текста, которые не поместились в отведённую высоту. */
  overflow: string[]
  roadProblems?: RoadSheetProblem[]
}

export type SheetOptions = {
  /** Добавить к узлам рабочего листа метки для переключателей видимости. */
  editorLayers?: boolean
  /** Размеры PNG активного каталога по коду; без записи знак рисуется квадратом. */
  signSizes: ReadonlyMap<string, SignSize>
  /** Строка источника изображений знаков для условных обозначений. */
  catalogLabel: string
  /** Состояние сохранения проекта для служебной строки листа. */
  revisionLabel: string
  /**
   * Выпускной лист: без отметки «черновик» и служебных строк. Включается только после явной
   * проверки составителем; расстановка при этом не становится нормативно подтверждённой.
   */
  release?: boolean
}

import { textWidth, wrapText } from './sheet-text'
export { textWidth, wrapText } from './sheet-text'

function metres(value: number): string {
  return decimalComma(Math.round(value * 100) / 100)
}

function blank(value: string, placeholder = '______________'): string {
  return value.trim() || placeholder
}

/** Место для подписи перед расшифровкой: «_______________ И.И. Иванов». */
function signatureLine(name: string): string {
  return `_______________ ${blank(name, '________________')}`
}

function signSize(code: string, sizes: ReadonlyMap<string, SignSize>): [number, number] {
  const base = drawnSignBase(code)
  const known = sizes.get(code) ?? (base ? sizes.get(base) : undefined)
  const plate = isPlate(code)
  const height = plate ? SIGN_HEIGHT * 0.62 : SIGN_HEIGHT
  if (!known || known.height <= 0) return plate ? [height * 2, height] : [height, height]
  return [(height * known.width) / known.height, height]
}

function codeLabel(code: string): string {
  return code.split(/[_#]/)[0] ?? code
}

type Box = [number, number, number, number]

const PLATE_GAP = 2
const CODE_STEP = 14

function drawPost(
  post: Extract<DraftSheet['placements'][number], { kind: 'sign-post' }>,
  options: SheetOptions,
  available: ReadonlySet<string>,
): { nodes: SheetNode[]; box: Box; extent: Box; codes: string[] } {
  const x = post.x
  const yc = post.y
  const codes = post.signIds.map((code) => signImageCode(code, available))
  const sizes = codes.map((code) => signSize(code, options.signSizes))
  const columns = postColumns(post.signIds).map((items) => ({
    items,
    width: Math.max(...items.map((index) => sizes[index]![0])),
    height:
      items.reduce((sum, index) => sum + sizes[index]![1], 0) + PLATE_GAP * (items.length - 1),
  }))
  const rowWidth =
    columns.reduce((sum, column) => sum + column.width, 0) +
    SIGN_GAP * Math.max(0, columns.length - 1)
  const top = yc - SIGN_HEIGHT / 2
  const bottom = top + SIGN_HEIGHT
  const right = post.stand === 'right'
  const down = post.side === 'down'
  let sx = right ? x - POLE_BAR - rowWidth : x + POLE_BAR
  const nodes: SheetNode[] = []
  let stackTop = top
  let stackBottom = bottom
  let codeLength = 0
  let codeLeft = Infinity
  let codeRight = -Infinity
  for (const column of columns) {
    // Столбец растёт от дороги: под дорогой — вниз от верхней кромки ряда, над дорогой — вверх
    // от нижней. Знак без табличек остаётся на оси стойки, как раньше.
    const single = column.items.length === 1
    const columnTop = single ? yc - column.height / 2 : down ? top : bottom - column.height
    let sy = columnTop
    for (const index of column.items) {
      const [w, h] = sizes[index]!
      nodes.push({ t: 'sign', x: sx + (column.width - w) / 2, y: sy, w, h, code: codes[index]! })
      sy += h + PLATE_GAP
    }
    const columnBottom = columnTop + column.height
    const edgeTop = Math.min(top, columnTop)
    const edgeBottom = Math.max(bottom, columnBottom)
    stackTop = Math.min(stackTop, edgeTop)
    stackBottom = Math.max(stackBottom, edgeBottom)
    column.items.forEach((index, position) => {
      const text = codeLabel(post.signIds[index]!)
      codeLength = Math.max(codeLength, textWidth(text, 12.5))
      const labelX =
        sx + column.width / 2 + 4.5 + (position - (column.items.length - 1) / 2) * CODE_STEP
      // Подписи кодов столбца с табличками расходятся шире самого столбца.
      codeLeft = Math.min(codeLeft, labelX - 14)
      codeRight = Math.max(codeRight, labelX + 4)
      nodes.push(
        down
          ? {
              t: 'text',
              x: labelX,
              y: edgeBottom + 5,
              text,
              size: 12.5,
              anchor: 'end',
              rotate: -90,
            }
          : {
              t: 'text',
              x: labelX,
              y: edgeTop - 5,
              text,
              size: 12.5,
              anchor: 'start',
              rotate: -90,
            },
      )
    })
    sx += column.width + SIGN_GAP
  }
  const barEnd = right ? x - POLE_BAR : x + POLE_BAR
  nodes.push(
    { t: 'line', x1: barEnd, y1: yc, x2: x, y2: yc, sw: 2 },
    { t: 'line', x1: x, y1: yc - 9, x2: x, y2: yc + 9, sw: 2.6 },
  )
  if (post.distanceLabel !== null) {
    const labelX = right ? x + 14 : x - 3
    if (down) {
      const end = 655 + post.dy
      nodes.push(
        { t: 'line', x1: x, y1: yc + 9, x2: x, y2: end, sw: 1.2 },
        {
          t: 'text',
          x: labelX,
          y: end,
          text: post.distanceLabel,
          size: 12.5,
          anchor: 'start',
          rotate: -90,
          cls: 'object-caption',
        },
      )
    } else {
      const end = 245 + post.dy
      nodes.push(
        { t: 'line', x1: x, y1: yc - 9, x2: x, y2: end, sw: 1.2 },
        {
          t: 'text',
          x: labelX,
          y: end,
          text: post.distanceLabel,
          size: 12.5,
          anchor: 'end',
          rotate: -90,
          cls: 'object-caption',
        },
      )
    }
  }
  const left = Math.min(x, right ? x - POLE_BAR - rowWidth : x) - 3
  const rightEdge = Math.max(x, right ? x : x + POLE_BAR + rowWidth) + 3
  // Повёрнутые коды над (под) знаками и выноска с подписью расстояния.
  let extentTop = down ? stackTop - 4 : stackTop - 5 - codeLength
  let extentBottom = down ? stackBottom + 5 + codeLength : stackBottom + 4
  let extentLeft = Math.min(left, codeLeft)
  let extentRight = Math.max(rightEdge, codeRight)
  if (post.distanceLabel !== null) {
    const labelLength = textWidth(post.distanceLabel, 12.5)
    if (post.branch) {
      // A -90° caption points toward the post: end-anchor above, start-anchor below.
      // Keep legacy main-road bounds unchanged; rotating their conservative opposite tail
      // would incorrectly put an invisible caption outside the page.
      const end = (down ? 655 : 245) + post.dy
      extentTop = Math.min(extentTop, down ? end - labelLength : end)
      extentBottom = Math.max(extentBottom, down ? end : end + labelLength)
    } else if (down) extentBottom = Math.max(extentBottom, 655 + post.dy + labelLength)
    else extentTop = Math.min(extentTop, 245 + post.dy - labelLength)
    const labelX = right ? x + 14 : x - 3
    extentLeft = Math.min(extentLeft, labelX - 14)
    extentRight = Math.max(extentRight, labelX + 4)
  }
  return {
    nodes,
    box: [left, stackTop - 4, rightEdge - left, stackBottom - stackTop + 8],
    extent: [extentLeft, extentTop, extentRight - extentLeft, extentBottom - extentTop],
    codes,
  }
}

function drawElement(
  item: Extract<DraftSheet['placements'][number], { kind: 'element' }>,
  available: ReadonlySet<string>,
  options: SheetOptions,
): { nodes: SheetNode[]; box: Box; codes: string[] } {
  const { x, y, width: w, height: h } = item
  if (item.elementKind === 'text') {
    const size = item.fontSize
    const lines = (item.text ?? '').split('\n')
    const nodes: SheetNode[] = lines.map((line, index) => ({
      t: 'text',
      x,
      y: y + index * size * 1.25,
      text: line,
      size,
      bold: item.bold,
    }))
    const width = Math.max(10, ...lines.map((line) => textWidth(line, size)))
    return { nodes, box: [x - 3, y - size, width + 6, size * 1.25 * lines.length + 4], codes: [] }
  }
  const box: Box = [x - 3, y - 3, w + 6, h + 6]
  if (item.elementKind === 'reg')
    return { nodes: [{ t: 'symbol', id: 'reg', x, y, w, h }], box, codes: [] }
  if (item.elementKind === 'cone')
    return { nodes: [{ t: 'symbol', id: 'cone', x, y, w, h }], box, codes: [] }
  if (item.elementKind === 'pit')
    return {
      nodes: [{ t: 'rect', x, y, w, h, fill: 'url(#sheet-hatch)', stroke: '#222', sw: 1.2 }],
      box,
      codes: [],
    }
  const mandatory = signImageCode('4.2.2', available)
  if (item.elementKind === 'car') {
    const bodyHeight = (w * 50) / 120
    // Знак 4.2.2 — на самом автомобиле прикрытия (ответ приёмки 15.10.2026, issue #95):
    // по центру кузова символа truck (кузов в viewBox 120×50 занимает x 4–76, y 10–38).
    const signSize = (bodyHeight * 28) / 50
    return {
      nodes: [
        { t: 'symbol', id: 'truck', x, y, w, h: bodyHeight },
        {
          t: 'sign',
          x: x + (w * 4) / 120 + ((w * 72) / 120 - signSize) / 2,
          y: y + (bodyHeight * 10) / 50,
          w: signSize,
          h: signSize,
          code: mandatory,
        },
      ],
      // Рисунок машины заканчивается на bodyHeight (символ truck сохраняет пропорции 120×50),
      // поэтому рамка объекта следует за рисунком, а не за редактируемым полем высоты: иначе
      // машина у края листа блокирует печать невидимым выходом либо, наоборот, уменьшенное
      // поле скрывает видимый выход (замечание Codex к PR #152).
      box: [x - 3, y - 3, w + 6, bodyHeight + 6],
      codes: [mandatory],
    }
  }
  // Переносной комплекс: красно-белая планка на стойках, знаки 1.25 и 4.2.2 над ней.
  const warning = signImageCode('1.25', available)
  const nodes: SheetNode[] = []
  for (let index = 0; index < 6; index++) {
    nodes.push({
      t: 'rect',
      x: x + 2 + (index * (w - 4)) / 6,
      y: y + h * 0.56,
      w: (w - 4) / 6,
      h: h * 0.12,
      fill: index % 2 ? '#fff' : '#e4032e',
    })
  }
  nodes.push(
    { t: 'rect', x: x + 2, y: y + h * 0.56, w: w - 4, h: h * 0.12, stroke: '#000', sw: 1 },
    { t: 'rect', x: x + 2, y: y + h * 0.5, w: 2.5, h: h * 0.5, fill: '#000' },
    { t: 'rect', x: x + w - 4.5, y: y + h * 0.5, w: 2.5, h: h * 0.5, fill: '#000' },
    { t: 'rect', x: x - 2, y: y + h - 2.5, w: 10, h: 2.5, fill: '#000' },
    { t: 'rect', x: x + w - 8, y: y + h - 2.5, w: 10, h: 2.5, fill: '#000' },
    {
      t: 'sign',
      x: x + w * 0.12,
      y,
      w: h * 0.52 * 1.12,
      h: h * 0.52,
      code: warning,
    },
    { t: 'sign', x: x + w * 0.58, y: y + h * 0.05, w: h * 0.45, h: h * 0.45, code: mandatory },
  )
  void options
  return { nodes, box, codes: [warning, mandatory] }
}

function textBlock(
  lines: Array<{ text: string; size: number; bold?: boolean; gap?: number; underline?: boolean }>,
  x: number,
  y: number,
  width: number,
  maxBottom: number,
  anchor: 'start' | 'middle',
  name: string,
  overflow: string[],
): SheetNode[] {
  const nodes: SheetNode[] = []
  let cursor = y
  for (const line of lines) {
    cursor += line.gap ?? 0
    for (const part of wrapText(line.text, width, line.size)) {
      cursor += line.size * 1.25
      nodes.push({
        t: 'text',
        x: anchor === 'middle' ? x + width / 2 : x,
        y: cursor,
        text: part,
        size: line.size,
        bold: line.bold,
        underline: line.underline,
        anchor,
      })
    }
  }
  if (cursor > maxBottom) overflow.push(name)
  return nodes
}

function titleSuffix(sheet: DraftSheet): string {
  if (sheet.template === 'b33') return 'направлений по одной полосе с помощью регулировщиков'
  if (sheet.regulationMode === 'signs')
    return 'направлений по одной полосе (очерёдность — знаки 2.6, 2.7)'
  if (sheet.regulationMode === 'one') return 'направлений по одной полосе с помощью регулировщика'
  if (sheet.regulationMode === 'two') return 'направлений по одной полосе с помощью регулировщиков'
  // Способ регулирования ещё не выбран: заголовок его не называет.
  return 'направлений по одной полосе'
}

/**
 * Примечания листа — введённые условия работ и правила для выбранного режима.
 * Типовые примечания образцов (время работ, зачехление знаков, передача схемы и т. п.)
 * не печатаются: их применимость и источники ещё не проверены (docs/standards.md).
 */
function notes(sheet: DraftSheet, release: boolean): string[] {
  const list: string[] = []
  // Пометка нужна при сверке черновика; на выпускном листе она не печатается.
  const decision = release ? '' : ' (решение составителя)'
  if (sheet.workConditions.kind !== 'unknown') {
    list.push(
      `Работы: ${sheet.workConditions.kind === 'short' ? 'краткосрочные' : 'долгосрочные'}, ${sheet.workConditions.durationHours === null ? 'уточнить' : decimalComma(sheet.workConditions.durationHours)} ч; ${sheet.workConditions.daylight === 'day' ? 'в светлое время' : sheet.workConditions.daylight === 'night' ? 'включая тёмное время' : 'время суток уточнить'}.`,
    )
    if (
      sheet.template === 'b33' ||
      sheet.regulationMode === 'one' ||
      sheet.regulationMode === 'two'
    )
      list.push(
        sheet.workConditions.regulatorsPresent
          ? 'Постоянное присутствие регулировщиков обеспечивать в течение всего срока работ (ОДМ, п. 6.4.3).'
          : 'Постоянное присутствие регулировщиков не подтверждено — требуется проверка.',
      )
  }
  if (sheet.template === 'b34') {
    if (sheet.regulationMode === 'signs')
      list.push(
        'Очерёдность проезда — знаки 2.6 и 2.7 (ГОСТ Р 58350-2019, п. 6.1.3, приложение Д; ОДМ, п. 6.4.4).',
      )
    else if (sheet.regulationMode === 'one')
      list.push(
        'Пропуск транспорта регулирует один регулировщик (ОДМ 218.6.019-2016, пп. 6.4.3, 13.7.5).',
      )
    else if (sheet.regulationMode === 'two')
      list.push(
        'Пропуск транспорта регулируют два регулировщика у начала и конца места работ (ОДМ 218.6.019-2016, п. 13.7.3).',
      )
  }
  // Требование к установке, а не утверждение о листе: фактическое положение регулировщиков
  // проверяет пункт «Регулировщики на листе» в «Проверить вручную».
  if (
    sheet.regulatorDistance &&
    (sheet.template === 'b33' || (sheet.template === 'b34' && sheet.regulationMode === 'two'))
  )
    list.push(
      `Регулировщиков устанавливать не ближе ${decimalComma(sheet.regulatorDistance.metres)} м до рабочей зоны (${sheet.regulatorDistance.source}).`,
    )
  if (sheet.settlement !== 'auto')
    list.push(
      `Расстояния установки знаков приняты для участка ${sheet.settlement === 'in' ? 'в населённом пункте' : 'вне населённого пункта'}${decision}.`,
    )
  if (sheet.signSize !== 'auto') list.push(`Типоразмер знаков ${sheet.signSize}${decision}.`)
  if (
    sheet.crossingFromPu66?.railwayLocation &&
    /^\d+(?:[.,]\d+)?$/.test(sheet.hourlyTraffic.trim())
  )
    list.push(
      `Принятая интенсивность движения — ${sheet.hourlyTraffic.trim().replace('.', ',')} авт/ч в двух направлениях.`,
    )
  list.push(...sheet.pu66Notes, ...(sheet.roadNotes ?? []))
  return list.map((text, index) => `${index + 1}. ${text}`)
}

const legendTexts = {
  reg: 'Регулировщик с жезлом (диском с красным сигналом или световозвращателем)',
  complex: 'Комплекс дорожных знаков переносной',
  car: 'Автомобиль прикрытия',
  cone: 'Конус дорожный',
  pit: 'Место производства работ',
} as const

/** Раскладка всего листа; одинаково используется на экране, в миниатюре и при печати. */
export function drawSheet(sheet: DraftSheet, options: SheetOptions): SheetDrawing {
  return sheetGeometry(sheet, options).drawing
}

/** Full object extents and fixed obstacles from the same projection used to print the sheet. */
export function branchPackingGeometry(sheet: DraftSheet, options: SheetOptions) {
  const { drawing, annotations, roadBoxes } = sheetGeometry(sheet, options)
  return {
    objectBoxes: drawing.objectBoxes,
    obstacles: [...annotations, ...roadBoxes.flatMap((item) => [item.branch, item.caption])],
  }
}

/** Fixed printed areas to keep clear when the editor separates overlapping posts. */
export function sheetEditorGeometry(sheet: DraftSheet, options: SheetOptions) {
  const { drawing, annotations, roadBoxes, legendIcons, edges } = sheetGeometry(sheet, options)
  const fixed: Box[] = [
    ...annotations,
    ...roadBoxes.flatMap(({ branch, caption }) => [branch, caption]),
  ]
  // Keep the entire road band clear. Reserve the legend pictograms as well as their labels.
  fixed.push([0, ROAD_TOP, SHEET_WIDTH, ROAD_BOTTOM - ROAD_TOP], ...legendIcons)
  for (const node of drawing.nodes) {
    if (node.t !== 'text' || node.rotate) continue
    const width = textWidth(node.text, node.size) * (node.bold ? 1.12 : 1)
    const left = node.x - (node.anchor === 'end' ? width : node.anchor === 'middle' ? width / 2 : 0)
    fixed.push([left, node.y - node.size, width, node.size * 1.3])
  }
  const guides: SheetGuide[] = Object.entries(sheet.anchors).map(([label, value]) => ({
    axis: 'x',
    value,
    start: 0,
    end: SHEET_HEIGHT,
    label,
  }))
  return { drawing, guides: [...guides, ...edges], obstacles: fixed }
}

function sheetGeometry(sheet: DraftSheet, options: SheetOptions) {
  const layer = (name: NonNullable<SheetNode['editorLayer']>) =>
    options.editorLayers ? { editorLayer: name } : undefined
  const available = new Set(options.signSizes.keys())
  const nodes: SheetNode[] = []
  const overflow: string[] = []
  const codes = new Set<string>()
  const { L0, L1, Z0, Z1, E, AX } = sheet.anchors
  const shortFront = sheet.template === 'b34'

  // Шапка: разработчик, наименование и сведения о работах, утверждение и согласование.
  const title = sheet.titleBlock
  nodes.push(
    ...textBlock(
      [
        { text: 'Разработано:', size: 17, bold: true },
        { text: blank(title.developer.organization), size: 13, gap: 6 },
        { text: blank(title.developer.position), size: 13, gap: 4 },
        { text: signatureLine(title.developer.name), size: 13, gap: 10 },
        { text: blank(title.developer.date, '«___» ____________ 20__г.'), size: 13, gap: 4 },
      ],
      20,
      40,
      330,
      235,
      'start',
      'Разработано',
      overflow,
    ),
  )
  const object = [
    'Наименование объекта: железнодорожный переезд',
    sheet.crossingFromPu66?.location || sheet.referenceId,
    sheet.crossingFromPu66?.railwayLocation?.station
      ? `ст. ${sheet.crossingFromPu66.railwayLocation.station}`
      : '',
    sheet.crossingFromPu66?.railwayLocation?.section || '',
    sheet.location,
  ]
    .filter(Boolean)
    .join(' ')
  const road = sheet.crossingFromPu66?.roadName
  nodes.push(
    ...textBlock(
      [
        {
          text: `Организация движения и ограждение зоны дорожных работ,\nна полосе движения с пропуском транспортных средств встречных\n${titleSuffix(sheet)}`,
          size: 20,
          bold: true,
        },
        { text: `Наименование организации: ${blank(title.work.organization)}`, size: 14, gap: 6 },
        { text: `${object}${road ? `, а/д «${road}»` : ''}`, size: 14, gap: 3 },
        {
          text: `Вид и характер дорожных работ: ${blank(title.work.description)}`,
          size: 14,
          gap: 3,
        },
        {
          text: `Срок выполнения работ: ${blank(title.work.period, '__.__.20__г. с __ ч. __ мин. до __ ч. __ мин')}`,
          size: 15,
          gap: 4,
        },
        {
          text: `Ответственные за проведение дорожных работ: ${title.responsible
            .map((person) => blank(responsibleLine(person)))
            .join('; ')}`,
          size: 14,
          gap: 3,
        },
      ],
      380,
      14,
      920,
      252,
      'middle',
      'Наименование и сведения о работах',
      overflow,
    ),
  )
  const year = blank(title.agreement.year, '20__')
  nodes.push(
    ...textBlock(
      [
        { text: 'Утверждаю:', size: 17, bold: true },
        { text: blank(title.approver.position), size: 13, gap: 3 },
        { text: blank(title.approver.organization), size: 13 },
        { text: signatureLine(title.approver.name), size: 13, gap: 10 },
        { text: `«____» _______________ ${year}г.`, size: 13, gap: 6 },
        { text: 'Согласовано:', size: 17, bold: true, gap: 10 },
        { text: blank(title.agreement.position), size: 13, gap: 3 },
        { text: signatureLine(title.agreement.name), size: 13, gap: 10 },
        { text: `«____» _______________ ${year}г.`, size: 13, gap: 6 },
      ],
      1370,
      14,
      300,
      300,
      'start',
      'Утверждаю и согласовано',
      overflow,
    ),
  )
  if (!options.release)
    nodes.push({
      t: 'text',
      x: SHEET_WIDTH / 2,
      y: 268,
      text: 'ЧЕРНОВИК · ДЛЯ ВНУТРЕННЕЙ СВЕРКИ',
      size: 13,
      bold: true,
      anchor: 'middle',
      fill: '#9b2934',
      cls: 'draft-mark',
    })

  const roadDrawing = drawRoadSheet(sheet.roadSheet)
  nodes.push(...roadDrawing.nodes)
  const laneArrow = (x: number, y: number, left: boolean): SheetNode => ({
    t: 'path',
    d: left
      ? `M${x} ${y} l12 -6 v4 h28 v4 h-28 v4 z`
      : `M${x + 40} ${y} l-12 -6 v4 h-28 v4 h28 v4 z`,
    fill: '#fff',
  })
  const tee = sheet.roadSheet.nodes.find((node) => node.kind === 'terminal-tee')
  if (tee?.position.approach !== 'left') nodes.push(laneArrow(30, 430, true))
  if (tee?.position.approach !== 'right') nodes.push(laneArrow(SHEET_WIDTH - 80, 430, true))
  if (tee?.position.approach !== 'left') nodes.push(laneArrow(30, 490, false))
  if (tee?.position.approach !== 'right') nodes.push(laneArrow(SHEET_WIDTH - 80, 490, false))
  // Подписи направлений не переносятся: длинная подпись останавливает печать.
  const directionWidth = 420
  if (
    tee?.position.approach !== 'left' &&
    textWidth(`← ${sheet.directions.left.trim()}`, 14) > directionWidth
  )
    overflow.push('Направление слева')
  if (
    tee?.position.approach !== 'right' &&
    textWidth(`${sheet.directions.right.trim()} →`, 14) > directionWidth
  )
    overflow.push('Направление справа')
  if (sheet.directions.left.trim() && tee?.position.approach !== 'left')
    nodes.push({
      t: 'text',
      ...layer('notes'),
      x: 10,
      y: 372,
      text: `← ${sheet.directions.left.trim()}`,
      size: 14,
    })
  if (sheet.directions.right.trim() && tee?.position.approach !== 'right')
    nodes.push({
      t: 'text',
      ...layer('notes'),
      x: SHEET_WIDTH - 10,
      y: 560,
      text: `${sheet.directions.right.trim()} →`,
      size: 14,
      anchor: 'end',
    })

  // Зона работ: сплошная штриховка для Б.33 и сплошного фронта Б.34, конусы по отводу и зоне.
  if (!shortFront)
    nodes.push({
      t: 'rect',
      x: Z0,
      y: 476,
      w: Z1 - Z0,
      h: 36,
      fill: 'url(#sheet-hatch)',
      stroke: '#222',
      sw: 1.5,
    })
  else if (sheet.frontStyle === 'solid')
    nodes.push({
      t: 'rect',
      x: Z0 + 4,
      y: 476,
      w: Math.max(10, Z1 - Z0 - 30),
      h: 36,
      fill: 'url(#sheet-hatch)',
      stroke: '#222',
      sw: 1.5,
    })
  const cones: Array<[number, number]> = []
  const taperSteps = shortFront ? 6 : 4
  for (let index = 0; !sheet.coneRows?.entry && index <= taperSteps; index++)
    cones.push([
      L0 + ((L1 - L0) * index) / taperSteps,
      LANE_EDGE + ((ZONE_LINE - LANE_EDGE) * index) / taperSteps,
    ])
  const along = Math.max(1, Math.round((Z1 - L1) / 18))
  for (let index = 1; index <= along - (sheet.coneRows?.exit && !shortFront ? 1 : 0); index++)
    cones.push([L1 + ((Z1 - L1) * index) / along, ZONE_LINE])
  if (!shortFront && !sheet.coneRows?.exit)
    for (let index = 1; index <= 4; index++)
      cones.push([Z1 + ((E - Z1) * index) / 4, ZONE_LINE + ((LANE_EDGE - ZONE_LINE) * index) / 4])
  cones
    .sort((a, b) => a[1] - b[1])
    .forEach(([cx, cy]) =>
      nodes.push({
        t: 'symbol',
        id: 'cone',
        ...layer('cones'),
        x: cx - 6,
        y: cy - 6.5,
        w: 12,
        h: 13.6,
      }),
    )

  // Ось переезда, подписи и ширина проезжей части из закреплённой карточки.
  const annotations: Box[] = [[AX - 1.5, 370, 3, 180]]
  nodes.push({ t: 'rect', x: AX - 1.5, y: 370, w: 3, h: 180, fill: '#111' })
  const addAxisLabel = (x: number, text: string) => {
    const length = textWidth(text, 12.5)
    nodes.push({
      t: 'text',
      ...layer('notes'),
      x,
      y: 368,
      text,
      size: 12.5,
      anchor: 'start',
      rotate: -90,
    })
    annotations.push([x - 13, 368 - length, 17, length])
  }
  addAxisLabel(AX - 10, 'ось ж/д переезда')
  const axisLabel = sheet.crossingFromPu66?.axisLabel
  if (axisLabel) {
    addAxisLabel(AX + 5, axisLabel)
    if (textWidth(axisLabel, 12.5) > 100) overflow.push('Подпись оси переезда')
  }
  // Ширина выводится так, как записана в карточке; ширина полосы не вычисляется.
  const width = sheet.crossingFromPu66?.carriagewayWidthMetres.trim()
  if (width)
    nodes.push({
      t: 'text',
      x: AX + 25,
      y: 432,
      ...layer('dimensions'),
      text: `ширина проезжей части ${width} м`,
      size: 14,
    })

  // Размерная цепочка отвода, участка перед фронтом, фронта и выходного отвода.
  const edges = [
    sheet.dimensionChain[0]?.startX ?? L0,
    ...sheet.dimensionChain.map((part) => part.endX),
  ]
  edges.forEach((x) => {
    nodes.push({
      t: 'line',
      ...layer('dimensions'),
      x1: x,
      y1: CARRIAGEWAY_BOTTOM,
      x2: x,
      y2: 735,
      sw: 1.3,
    })
    annotations.push([x - 1, CARRIAGEWAY_BOTTOM, 2, 735 - CARRIAGEWAY_BOTTOM])
  })
  sheet.dimensionChain.forEach((part) => {
    annotations.push([part.startX, DIMENSION_Y - 24, part.endX - part.startX, 26])
    nodes.push(
      {
        t: 'line',
        ...layer('dimensions'),
        x1: part.startX + 1,
        y1: DIMENSION_Y,
        x2: part.endX - 1,
        y2: DIMENSION_Y,
        sw: 1.3,
        arrows: true,
      },
      {
        t: 'text',
        ...layer('dimensions'),
        x: (part.startX + part.endX) / 2,
        y: DIMENSION_Y - 8,
        text: metres(part.enteredMetres),
        size: 14,
        anchor: 'middle',
        cls: 'dimension-label',
      },
    )
  })

  // Объекты составителя: стойки со знаками и элементы.
  const objectBoxes: SheetDrawing['objectBoxes'] = []
  for (const item of sheet.placements) {
    const drawn =
      item.kind === 'sign-post'
        ? drawPost(item, options, available)
        : drawElement(item, available, options)
    drawn.codes.forEach((code) => codes.add(code))
    const rotation = item.kind === 'sign-post' ? (item.branch?.rotation ?? 0) : 0
    const scale = item.kind === 'sign-post' ? (item.branch?.scale ?? item.drawingScale ?? 1) : 1
    const box =
      rotation || scale !== 1
        ? rotatePostBox(drawn.box, item.x, item.y, rotation, scale)
        : drawn.box
    const rawExtent = 'extent' in drawn ? (drawn.extent as Box) : drawn.box
    const extent =
      rotation || scale !== 1
        ? rotatePostBox(rawExtent, item.x, item.y, rotation, scale)
        : rawExtent
    objectBoxes.push({
      id: item.id,
      kind: item.kind,
      box,
      extent,
      ...(item.kind === 'sign-post' && item.branch ? { roadBranchNodeId: item.branch.nodeId } : {}),
    })
    nodes.push({
      t: 'group',
      objectId: item.id,
      cls: `placed-object ${item.kind === 'sign-post' ? 'sign-post' : item.elementKind}`,
      box,
      ...(rotation || scale !== 1
        ? {
            rotation: {
              degrees: rotation,
              cx: item.x,
              cy: item.y,
              ...(scale !== 1 ? { scale } : {}),
            },
          }
        : {}),
      children: drawn.nodes,
    })
  }

  // Условные обозначения.
  nodes.push({
    t: 'text',
    x: 60,
    y: 800,
    text: 'Условные обозначения:',
    size: 17,
    bold: true,
    underline: true,
  })
  const kinds = new Set(
    sheet.placements.flatMap((item) =>
      item.kind === 'element' && item.elementKind !== 'text' ? [item.elementKind] : [],
    ),
  )
  kinds.add('cone')
  // Штриховка зоны Б.33 и сплошного фронта Б.34 рисуется всегда, поэтому обозначение нужно всегда.
  if (!shortFront || sheet.frontStyle === 'solid') kinds.add('pit')
  const legend: Array<['sign' | keyof typeof legendTexts, string]> = [
    [
      'sign',
      sheet.yellowTemporarySigns
        ? 'Дорожный знак с жёлтым световозвращающим фоном изображения'
        : 'Дорожный знак',
    ],
    ...(['reg', 'complex', 'car', 'cone', 'pit'] as const)
      .filter((kind) => kinds.has(kind))
      .map((kind): ['sign' | keyof typeof legendTexts, string] => [
        kind,
        kind === 'pit' && shortFront
          ? sheet.frontStyle === 'solid'
            ? 'Место производства работ (сплошной фронт)'
            : 'Места производства работ (частичный фронт)'
          : legendTexts[kind],
      ]),
  ]
  const legendIcons: Box[] = []
  const legendStep = legend.length > 6 ? 44 : 52
  legend.forEach(([kind, text], index) => {
    const y = 822 + index * legendStep
    legendIcons.push([88, y - 6, 58, 48])
    if (kind === 'sign') {
      const code = signImageCode('1.25', available)
      if (available.has(code)) {
        codes.add(code)
        nodes.push({ t: 'sign', x: 95, y, w: 40, h: 36, code })
      } else {
        // Обозначение знака вообще, а не конкретного PNG: без архива рисуется контур треугольника.
        nodes.push({
          t: 'path',
          d: `M115 ${y + 2} L135 ${y + 34} L95 ${y + 34} Z`,
          fill: sheet.yellowTemporarySigns ? '#ffd200' : '#fff',
          stroke: '#e30613',
          sw: 4,
        })
      }
    } else {
      const size = {
        reg: [22, 30],
        cone: [18, 21],
        complex: [44, 38],
        car: [48, 46],
        pit: [50, 24],
      }[kind]
      const drawn = drawElement(
        {
          kind: 'element',
          id: 0,
          x: 115 - size[0]! / 2,
          y: y + 18 - size[1]! / 2 + (kind === 'car' ? 2 : 0),
          width: size[0]!,
          height: size[1]!,
          elementKind: kind,
          text: null,
          fontSize: 14,
          bold: false,
        },
        available,
        options,
      )
      drawn.codes.forEach((code) => codes.add(code))
      nodes.push(...drawn.nodes)
    }
    nodes.push({ t: 'text', x: 170, y: y + 24, text: `- ${text}`, size: 15 })
  })
  if (!options.release)
    nodes.push({
      t: 'text',
      x: 20,
      y: SHEET_HEIGHT - 46,
      text: options.catalogLabel,
      size: 11,
      italic: true,
      fill: '#777',
    })

  // Примечания.
  const noteLines = notes(sheet, options.release === true)
  const noteSize = noteLines.length > 8 ? 13.5 : 14.5
  if (noteLines.length || !options.release)
    nodes.push(
      ...textBlock(
        [
          { text: 'Примечание:', size: 17, bold: true, underline: true },
          ...noteLines.map((text) => ({ text, size: noteSize, gap: 3 })),
        ],
        900,
        780,
        760,
        1150,
        'start',
        'Примечание',
        overflow,
      ),
    )
  // Нормативный источник схемы печатается и на выпускном листе: лист должен быть проверяемым.
  nodes.push({
    t: 'text',
    x: 20,
    y: SHEET_HEIGHT - 30,
    // Выпускной лист ссылается только на рисунок ОДМ (решение составителя 12.10.2026). Правило
    // выбора варианта остаётся на черновике для сверки: оно описано как правило, а не как
    // утверждение о выборе — вариант, оставленный вопреки порогу, отмечается при проверке.
    text: `Схема по ОДМ 218.6.019-2016, приложение Б, ${
      shortFront
        ? 'рис. Б.34: пропуск встречных направлений по одной полосе'
        : 'рис. Б.33: пропуск встречных направлений по одной полосе с помощью регулировщиков'
    }.${
      options.release
        ? ''
        : shortFront && sheet.frontStyle === 'part' && sheet.front > sheet.b34MaxFrontMetres
          ? ' Выбор варианта (решение проекта): Б.34 с частичным фронтом свыше порога выбрана явно.'
          : ` Выбор варианта (решение проекта): фронт работ до ${decimalComma(sheet.b34MaxFrontMetres)} м включительно — Б.34, более — Б.33.`
    }`,
    size: 11,
    italic: true,
    fill: '#555',
    cls: 'source-line',
  })
  if (!options.release)
    nodes.push({
      t: 'text',
      x: 20,
      y: SHEET_HEIGHT - 14,
      text: `${options.revisionLabel} Черновик: расстановка и применимость не подтверждены.`,
      size: 11,
      italic: true,
      fill: '#9b2934',
    })

  const roadProblems = [
    ...roadDrawing.problems,
    ...roadObjectProblems(roadDrawing.boxes, objectBoxes, tee, annotations),
  ]
  const drawing: SheetDrawing = {
    nodes,
    objectBoxes,
    signCodes: [...codes],
    overflow,
    ...(roadProblems.length ? { roadProblems } : {}),
  }
  return {
    drawing,
    annotations,
    roadBoxes: roadDrawing.boxes,
    legendIcons,
    edges: roadDrawing.edges,
  }
}

/** Пары стоек, чьи знаки перекрываются на листе. */
export function overlappingPosts(drawing: SheetDrawing): Array<[number, number]> {
  const posts = drawing.objectBoxes.filter((item) => item.kind === 'sign-post')
  const pairs: Array<[number, number]> = []
  for (let first = 0; first < posts.length; first++) {
    const [ax, ay, aw, ah] = posts[first]!.box
    for (let second = first + 1; second < posts.length; second++) {
      const [bx, by, bw, bh] = posts[second]!.box
      if (ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by)
        pairs.push([posts[first]!.id, posts[second]!.id])
    }
  }
  return pairs
}

/** Объекты, которые вместе с выносками и подписями выходят за поле листа. */
export function objectsOutside(drawing: SheetDrawing): number[] {
  return drawing.objectBoxes
    .filter(
      ({ extent: [x, y, w, h] }) => x < 0 || y < 0 || x + w > SHEET_WIDTH || y + h > SHEET_HEIGHT,
    )
    .map((item) => item.id)
}
