import { z } from 'zod'
import type { Scheme } from './model.ts'
import { decisionEvidenceSchema } from './decision-evidence-schema.ts'
import {
  roadLayoutSchema,
  roadObjectLinkSchema,
  checkRoadLayoutPlacements,
  checkRoadCalculationSources,
} from './road-layout.ts'
import {
  crossingSchema,
  currentTemplateSchema,
  currentPostSchema,
  currentElementSchema,
  titleBlockSchema,
  signImagesSchema,
  projectParametersSchema,
  sourceSchema,
  reviewMarksSchema,
} from './project-values.ts'

function checkPlacements(
  scheme: Pick<Scheme, 'placements' | 'nextPlacementId'>,
  context: z.RefinementCtx,
): void {
  const ids = new Set<number>()
  let highestId = 0
  for (const [index, placement] of scheme.placements.entries()) {
    if (ids.has(placement.id)) {
      context.addIssue({
        code: 'custom',
        path: ['placements', index, 'id'],
        message: 'Повторяющийся идентификатор объекта',
      })
    }
    ids.add(placement.id)
    highestId = Math.max(highestId, placement.id)
  }
  if (scheme.nextPlacementId <= highestId) {
    context.addIssue({
      code: 'custom',
      path: ['nextPlacementId'],
      message: 'Номер следующего объекта уже занят',
    })
  }
}

function checkModernScheme(scheme: Scheme, context: z.RefinementCtx): void {
  checkPlacements(scheme, context)
  const activeZone = scheme.parameters.workZones[scheme.template.code]
  if (activeZone === null) {
    context.addIssue({
      code: 'custom',
      path: ['parameters', 'workZones', scheme.template.code],
      message: 'Для выбранного варианта нужны размеры зоны работ',
    })
  }
  // Соответствие фронта и варианта — правило проекта с настраиваемым порогом, а не
  // инвариант хранения: проект, сохранённый при прежнем пороге, должен открываться.
  // Расхождение показывает проверка листа (пункт «Вариант и длина фронта»).
}

function checkSpeedConditions(
  scheme: { parameters: { speedConditions: { road: string } } },
  context: z.RefinementCtx,
): void {
  if (scheme.parameters.speedConditions.road === 'motorway')
    context.addIssue({
      code: 'custom',
      path: ['parameters', 'speedConditions', 'road'],
      message:
        'Автомагистраль доступна только для справки; для схемы переезда выберите другое условие.',
    })
}

// Порядок полей входит в сериализованные отпечатки.
export const schemeSchema = z
  .strictObject({
    id: z.uuid(),
    createdAt: z.iso.datetime(),
    template: currentTemplateSchema,
    titleBlock: titleBlockSchema,
    placements: z
      .array(z.discriminatedUnion('kind', [currentPostSchema, currentElementSchema]))
      .max(2_000),
    nextPlacementId: z.number().int().positive(),
    signImages: signImagesSchema,
    crossing: crossingSchema,
    parameters: projectParametersSchema,
    source: sourceSchema,
    reviewMarks: reviewMarksSchema.default(() => ({})),
    schemaVersion: z.literal(17),
    decisionEvidence: decisionEvidenceSchema.default({ speed: null, regulation: null }),
    roadLayout: roadLayoutSchema,
    roadObjectExclusions: z
      .strictObject({
        objects: z
          .array(z.strictObject({ post: currentPostSchema, link: roadObjectLinkSchema }))
          .min(1)
          .max(2_000),
        placementOrder: z.array(z.number().int().positive()).max(2_000),
        linkOrder: z.array(z.number().int().positive()).max(2_000),
      })
      .optional(),
  })
  .superRefine(checkModernScheme)
  .superRefine(checkSpeedConditions)
  .superRefine(checkRoadLayoutPlacements)
  .superRefine(checkRoadCalculationSources)
  .superRefine((scheme, context) => {
    const reserved = new Set(scheme.placements.map((post) => post.id))
    if (scheme.placements.length + (scheme.roadObjectExclusions?.objects.length ?? 0) > 2_000)
      context.addIssue({
        code: 'custom',
        path: ['roadObjectExclusions'],
        message: 'Слишком много объектов вместе с исключёнными стойками.',
      })
    if (scheme.roadObjectExclusions) {
      const { placementOrder, linkOrder, objects } = scheme.roadObjectExclusions
      if (
        new Set(placementOrder).size !== placementOrder.length ||
        new Set(linkOrder).size !== linkOrder.length ||
        objects.some(
          ({ post }) => !placementOrder.includes(post.id) || !linkOrder.includes(post.id),
        )
      )
        context.addIssue({
          code: 'custom',
          path: ['roadObjectExclusions'],
          message: 'Неверный порядок восстановления исключённых стоек.',
        })
    }
    for (const [index, excluded] of (scheme.roadObjectExclusions?.objects ?? []).entries()) {
      const path = ['roadObjectExclusions', 'objects', index]
      if (
        reserved.has(excluded.post.id) ||
        excluded.post.id >= scheme.nextPlacementId ||
        excluded.link.placementId !== excluded.post.id
      )
        context.addIssue({
          code: 'custom',
          path,
          message: 'Идентификатор исключённой стойки занят или не соответствует сохранённой связи.',
        })
      reserved.add(excluded.post.id)
      if (excluded.post.distance && excluded.post.distanceLabel !== null)
        context.addIssue({
          code: 'custom',
          path,
          message: 'У исключённой стойки с расстоянием подпись строится из расстояния.',
        })
      const linked = roadLayoutSchema.safeParse({ ...scheme.roadLayout, links: [excluded.link] })
      if (
        !linked.success &&
        !scheme.roadLayout.detached?.some((item) => item.placementId === excluded.post.id)
      )
        for (const issue of linked.error.issues)
          context.addIssue({ code: 'custom', path, message: issue.message })
    }
  })
  .superRefine((scheme, context) => {
    for (const [index, placement] of scheme.placements.entries())
      if (placement.kind === 'sign-post' && placement.distance && placement.distanceLabel !== null)
        context.addIssue({
          code: 'custom',
          path: ['placements', index, 'distanceLabel'],
          message: 'У стойки с расстоянием подпись строится из расстояния',
        })
  })
