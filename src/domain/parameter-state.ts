import { z } from 'zod'
import { documentBasisSchema } from './decision-evidence-schema.ts'

export const parameterValueSchema = z.union([
  z.number().finite(),
  z.record(z.string().min(1).max(80), z.string().min(1).max(20)),
])
export type ParameterValue = z.infer<typeof parameterValueSchema>

/** Только фиксированные коды причин и полей; свободный текст не попадает в диагностику. */
export const parameterRejectionReasons = [
  'invalid-request',
  'invalid-value',
  'unknown-parameter',
  'no-document',
  'document-changed',
  'source-not-found',
  'note-required',
  'pdf-unreadable',
] as const
export type ParameterRejectionReason = (typeof parameterRejectionReasons)[number]
export const parameterRejectionSchema = z.strictObject({
  error: z.string(),
  reason: z.enum(parameterRejectionReasons),
  field: z.enum(['value', 'note', 'confirmedBy', 'document', 'request']),
})
export type ParameterRejectionField = z.infer<typeof parameterRejectionSchema>['field']

export const confirmationSchema = z.strictObject({
  id: z.number().int().positive(),
  parameterId: z.string(),
  /** Документ библиотеки (редакция), по которому подтверждено значение; null — решение составителя. */
  documentId: z.number().int().positive().nullable(),
  documentLabel: z.string(),
  clause: z.string(),
  page: z.number().int().positive().nullable(),
  quote: z.string(),
  fragment: z.string(),
  value: parameterValueSchema,
  confirmedBy: z.string(),
  confirmedAt: z.string(),
  note: z.string(),
})
export type ParameterConfirmation = z.infer<typeof confirmationSchema>

export type ParameterStatus =
  /** Подтверждено по действующей редакции (или решение составителя). */
  | { kind: 'confirmed' }
  /** Подтверждено по прежней редакции; в действующей фрагмент пункта тот же. */
  | { kind: 'same-text'; previous: string }
  /** Подтверждено по прежней редакции; в действующей фрагмент изменился или не найден. */
  | { kind: 'changed'; previous: string }
  | { kind: 'unconfirmed' }
  /**
   * Подтверждение записано, но значение не проходит текущую проверку (например, в таблице нет
   * обязательной строки). Расчёты используют значение прототипа до нового подтверждения.
   */
  | { kind: 'invalid'; problem: string }
  /** Документа с этим обозначением нет в библиотеке или действующая редакция не определена. */
  | { kind: 'no-document' }

export const parameterStateSchema = z.strictObject({
  id: z.string(),
  /** Отпечаток действующего документа и связанных изменений ПДД; старые ответы API поддерживаются. */
  sourceFingerprint: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  status: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('confirmed') }),
    z.strictObject({ kind: z.literal('same-text'), previous: z.string() }),
    z.strictObject({ kind: z.literal('changed'), previous: z.string() }),
    z.strictObject({ kind: z.literal('unconfirmed') }),
    z.strictObject({ kind: z.literal('invalid'), problem: z.string() }),
    z.strictObject({ kind: z.literal('no-document') }),
  ]),
  document: z
    .strictObject({
      id: z.number(),
      label: z.string(),
      sha256: z.string(),
      effectiveFrom: z.string().optional(),
    })
    .nullable(),
  amendmentDocuments: z.array(documentBasisSchema).optional(),
  confirmationDocument: documentBasisSchema.nullable().optional(),
  quote: z
    .strictObject({ page: z.number(), text: z.string(), rows: z.array(z.string()).optional() })
    .nullable(),
  suggestion: parameterValueSchema.nullable(),
  confirmation: confirmationSchema.nullable(),
  /** Действующие изменения к документу, в тексте которых упоминается пункт. */
  amendments: z.array(z.string()),
})
export type ParameterState = z.infer<typeof parameterStateSchema>
