import { z } from 'zod'
import { PHONE_PATTERN } from './title-block.ts'
import { pu66SnapshotSchema } from './pu66-snapshot.ts'
import { speedConditionsSchema } from './decision-evidence-schema.ts'
import { DISTANCE_MARKERS } from './post-distance.ts'

const finite = z.number().finite()
const text = z.string().max(5_000)
export const anchorSchema = z.enum(['abs', 'L0', 'L1', 'Z0', 'Z1', 'E', 'AX'])
const anchor = anchorSchema

const workZoneSchema = z.strictObject({
  taperMetres: finite.positive(),
  bufferMetres: finite.positive(),
  workMetres: finite.positive(),
  labels: z.strictObject({ taper: text, buffer: text, work: text }),
})

export const crossingSchema = z.discriminatedUnion('source', [
  z.strictObject({
    referenceId: z.string().min(1).max(120),
    source: z.literal('legacy-pu66'),
    snapshot: z.null(),
  }),
  z.strictObject({
    referenceId: z.string().min(1).max(120),
    source: z.literal('entered-by-editor'),
    snapshot: z.null(),
  }),
  z.strictObject({
    referenceId: z.string().min(1).max(120),
    source: z.literal('local-pu66'),
    snapshot: pu66SnapshotSchema,
  }),
])

const templateSchema = z.strictObject({
  code: z.enum(['b33', 'b34']),
  sourceReference: z.literal('ОДМ 218.6.019-2016'),
  reviewStatus: z.literal('not-verified'),
})
/** Версия условной раскладки шаблона: draft-2 — состав стоек по рисункам Б.33/Б.34. */
export const currentTemplateSchema = templateSchema.extend({
  projectionVersion: z.enum(['draft-1', 'draft-2']),
})

const position = z.strictObject({ anchor, offsetXSvg: finite })

/** Место объекта в черновом шаблоне: сохраняется при ручной правке, чтобы пересборка не дублировала его. */
const templateSlot = z
  .string()
  .regex(/^[A-Za-z0-9:._-]{1,40}$/)
  .optional()

const signPlacementSchema = z.strictObject({
  kind: z.literal('sign-post'),
  id: z.number().int().positive(),
  generatedByTemplate: z.boolean(),
  templateSlot,
  position: position.extend({ offsetYSvg: finite }),
  side: z.enum(['up', 'down']),
  stand: z.enum(['left', 'right']),
  signIds: z.array(z.string().min(1).max(120)).min(1).max(20),
  distanceLabel: text.nullable(),
})

/** Поля расстояний этапа 2, с которыми может быть связана стойка. */
export const distanceMarkerSchema = z.enum(DISTANCE_MARKERS)
/** Подход к месту работ: слева (движение по нижней полосе) или справа (по верхней). */
export const approachSchema = z.enum(['left', 'right'])

/**
 * Расстояние стойки до начала работ для своего подхода, м (v10, ADR-0008). `marker` — стойка
 * следует за полем расстояния этапа 2; `metres` — собственное число. Положение на листе и
 * подпись на выноске выводятся из расстояния; `null` — стойка без расстояния, её положение
 * задано условной координатой.
 */
export const postDistanceSchema = z.discriminatedUnion('by', [
  z.strictObject({
    by: z.literal('marker'),
    approach: approachSchema,
    marker: distanceMarkerSchema,
  }),
  z.strictObject({
    by: z.literal('metres'),
    approach: approachSchema,
    metres: finite.nonnegative().max(10_000),
  }),
])

export const currentPostSchema = signPlacementSchema.extend({
  distance: postDistanceSchema.nullable(),
})

const elementPlacementSchema = z.strictObject({
  kind: z.literal('element'),
  id: z.number().int().positive(),
  generatedByTemplate: z.boolean(),
  templateSlot,
  elementKind: z.enum(['reg', 'cone', 'car', 'complex', 'pit', 'text']),
  position: position.extend({ ySvg: finite }),
  sizeSvg: z.strictObject({ width: finite.nonnegative(), height: finite.nonnegative() }),
  text: text.nullable(),
  fontSizeSvg: finite.positive().nullable(),
  bold: z.boolean(),
})

export const currentElementSchema = elementPlacementSchema.extend({
  position: position.extend({ ySvg: finite, zoneFraction: finite.optional() }),
})

/** Телефон ответственного по маске +7 (XXX) XXX-XX-XX или пусто, пока не введён. */
export const phoneSchema = z.union([z.literal(''), z.string().regex(PHONE_PATTERN)])
export const responsiblePersonSchema = z.strictObject({
  position: text,
  name: text,
  phone: phoneSchema,
})

/**
 * Реквизиты листа v6: должность разработчика; ответственные отдельными полями — первый
 * обязателен, второй по желанию. Подписи на листе рисуются строкой «______ ФИО».
 */
export const titleBlockSchema = z.strictObject({
  developer: z.strictObject({ organization: text, position: text, name: text, date: text }),
  work: z.strictObject({ organization: text, description: text, period: text }),
  responsible: z.array(responsiblePersonSchema).min(1).max(2),
  approver: z.strictObject({ position: text, organization: text, name: text }),
  agreement: z.strictObject({ position: text, name: text, year: text }),
})

/**
 * Отметки ручной проверки: пункт «Проверить вручную» → отпечаток его содержания на момент
 * отметки. Если содержание пункта изменилось, отметка перестаёт действовать.
 */
export const reviewMarksSchema = z
  .record(
    z.string().min(1).max(80),
    z.strictObject({ fingerprint: z.string().min(1).max(128), markedAt: z.iso.datetime() }),
  )
  .refine((marks) => Object.keys(marks).length <= 100, 'Слишком много отметок проверки')

const parameterFields = {
  locationText: text,
  directions: z.strictObject({ left: text, right: text }),
  signDistancesMetres: z.strictObject({
    d300: finite.nonnegative().nullable(),
    d250: finite.nonnegative().nullable(),
    d150: finite.nonnegative().nullable(),
    d50: finite.nonnegative().nullable(),
  }),
  speedStagesKmh: z.tuple([finite.positive(), finite.positive(), finite.positive()]),
  yellowTemporarySigns: z.boolean(),
}

const signDistancesV5Schema = parameterFields.signDistancesMetres.extend({
  n100: finite.nonnegative().nullable(),
  n50: finite.nonnegative().nullable(),
})

const regulationSchema = z.strictObject({
  mode: z.enum(['auto', 'signs', 'one', 'two']),
  hourly: text,
  k: finite,
  vis: z.boolean(),
  straight: z.boolean(),
  last: text.nullable(),
})

export const defaultLegacyParameters = {
  location: 'auto' as const,
  signSize: 'auto' as const,
  settlementSpeedKmh: 60,
  lastSettlement: null,
  frontStyle: 'part' as const,
  frontFromPu66: false,
  regulation: {
    mode: 'auto' as const,
    hourly: '',
    k: 0,
    vis: false,
    straight: false,
    last: null,
  },
}

const legacySourceSchema = z.strictObject({
  kind: z.literal('legacy-html-v1'),
  importedAt: z.iso.datetime(),
  originalJson: z
    .string()
    .min(1)
    .max(10 * 1024 * 1024),
})

export const workConditionsSchema = z.strictObject({
  kind: z.enum(['unknown', 'short', 'long']).default('unknown'),
  durationHours: finite.positive().nullable().default(null),
  daylight: z.enum(['unknown', 'day', 'night']).default('unknown'),
  regulatorsPresent: z.boolean().default(false),
  sectionMetres: finite.positive().nullable().default(null),
})

export const signImagesSchema = z
  .strictObject({
    catalog: z
      .strictObject({ documentCode: text, edition: text, id: z.number().int().positive() })
      .nullable(),
    revisions: z.record(z.string().min(1).max(120), z.number().int().positive()),
  })
  .default(() => ({ catalog: null, revisions: {} }))

export const projectParametersSchema = z.strictObject({
  ...parameterFields,
  signDistancesMetres: signDistancesV5Schema,
  location: z.enum(['auto', 'in', 'out']),
  signSize: z.enum(['auto', 'I', 'II', 'III', 'IV']),
  lastSettlement: z.boolean().nullable(),
  frontStyle: z.enum(['part', 'solid']),
  frontFromPu66: z.boolean(),
  regulation: regulationSchema,
  workZones: z.strictObject({ b33: workZoneSchema.nullable(), b34: workZoneSchema.nullable() }),
  approachSpeedKmh: finite.positive().nullable(),
  workConditions: workConditionsSchema.default({
    kind: 'unknown',
    durationHours: null,
    daylight: 'unknown',
    regulatorsPresent: false,
    sectionMetres: null,
  }),
  speedConditions: speedConditionsSchema.default({ road: '', vehicle: '' }),
})

export const sourceSchema = z.union([
  legacySourceSchema,
  z.strictObject({ kind: z.literal('created-in-editor') }),
])

export type TitleBlock = z.infer<typeof titleBlockSchema>
export type Crossing = z.infer<typeof crossingSchema>
export type Template = z.infer<typeof templateSchema>
export type SignPlacement = z.infer<typeof currentPostSchema>
export type ElementPlacement = z.infer<typeof currentElementSchema>
export type WorkZone = z.infer<typeof workZoneSchema>
export type ProjectParameters = z.infer<typeof projectParametersSchema>
export type SignImages = z.infer<typeof signImagesSchema>
export type ProjectSource = z.infer<typeof sourceSchema>
