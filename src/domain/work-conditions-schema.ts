import { z } from 'zod'

export const workConditionsSchema = z.strictObject({
  kind: z.enum(['unknown', 'short', 'long']).default('unknown'),
  durationHours: z.number().finite().positive().nullable().default(null),
  daylight: z.enum(['unknown', 'day', 'night']).default('unknown'),
  regulatorsPresent: z.boolean().default(false),
  sectionMetres: z.number().finite().positive().nullable().default(null),
})

export type WorkConditions = z.infer<typeof workConditionsSchema>
