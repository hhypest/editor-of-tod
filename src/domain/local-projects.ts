import { z } from 'zod'
import { schemeSchema } from './project-schema.ts'

export const MAX_LOCAL_PROJECT_BYTES = 32 * 1024 * 1024

export const projectWriteSchema = z.strictObject({
  scheme: schemeSchema,
  expectedRevision: z.number().int().nonnegative(),
})

export const projectRestoreSchema = z.strictObject({
  sourceRevision: z.number().int().positive(),
  expectedRevision: z.number().int().positive(),
})

export const projectManagementSchema = z.strictObject({
  expectedRevision: z.number().int().positive(),
  expectedManagementVersion: z.number().int().nonnegative(),
  change: z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('note'), note: z.string().trim().max(2000) }),
    z.strictObject({ action: z.literal('archive') }),
    z.strictObject({ action: z.literal('unarchive') }),
  ]),
})
export type ProjectManagementInput = z.infer<typeof projectManagementSchema>
export const projectManagementReceipt = z.strictObject({ backup: z.string().nullable() })

export const projectRecordSchema = z.strictObject({
  scheme: schemeSchema,
  revision: z.number().int().positive(),
  updatedAt: z.iso.datetime(),
  /**
   * Формат, в котором редакция записана в локальной базе; `scheme` уже поднята до текущего.
   * По нему при открытии сообщается то же, что при открытии файла прежнего формата.
   */
  storedSchemaVersion: z.number().int().positive().optional(),
})

export const projectSummarySchema = z.strictObject({
  id: z.uuid(),
  referenceId: z.string(),
  locationText: z.string(),
  templateCode: z.enum(['b33', 'b34']),
  revision: z.number().int().positive(),
  updatedAt: z.iso.datetime(),
  /** Сведения последней редакции, по которым составитель узнаёт проект в списке. */
  crossingLocation: z.string(),
  roadName: z.string(),
  directionLeft: z.string(),
  directionRight: z.string(),
  workDescription: z.string(),
  note: z.string().default(''),
  archivedAt: z.iso.datetime().nullable().default(null),
  managementVersion: z.number().int().nonnegative().default(0),
})

export const projectRevisionSchema = projectRecordSchema.pick({ revision: true, updatedAt: true })

export type ProjectSummary = z.infer<typeof projectSummarySchema>
export type ProjectRecord = z.infer<typeof projectRecordSchema>
export type ProjectRevision = z.infer<typeof projectRevisionSchema>
