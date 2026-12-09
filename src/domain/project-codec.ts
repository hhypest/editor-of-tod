import type { z } from 'zod'
import type { Scheme } from './model.ts'
import { schemeSchema } from './project-schema.ts'
import { defaultLegacyParameters } from './project-values.ts'
import { upgradeTitleBlock } from './migrate-title-block.ts'
import { migrateRoadLayout } from './migrate-road-layout.ts'
import { adoptPostDistances } from './post-distance.ts'
import { legacySpeedInputFingerprint, speedInputFingerprint } from './speed-evidence-input.ts'
import {
  schemeV2Schema,
  schemeV3Schema,
  schemeV4Schema,
  schemeV5Schema,
  schemeV6Schema,
  schemeV7Schema,
  schemeV8Schema,
  schemeV9Schema,
} from './formats/frozen/project-v2-v9.ts'
import { schemeV10Schema } from './formats/frozen/project-v10.ts'
import { schemeV11Schema } from './formats/frozen/project-v11.ts'
import { schemeV12Schema } from './formats/frozen/project-v12.ts'
import { schemeV13Schema } from './formats/frozen/project-v13.ts'
import { schemeV14Schema } from './formats/frozen/project-v14.ts'
import { schemeV15Schema } from './formats/frozen/project-v15.ts'
import { schemeV16Schema } from './formats/frozen/project-v16.ts'

/**
 * Запись основания скорости v9 считала отпечаток по стойкам v9. Если он совпадает со стойками
 * файла, исходные данные с момента записи не менялись — отпечаток пересчитывается по
 * обновлённым стойкам, и запись остаётся действующей. Иначе запись переносится как есть и
 * остаётся устаревшей (замечание Codex к PR #150).
 */
function carrySpeedEvidence(
  previous: z.infer<typeof schemeV9Schema>,
  placements: Parameters<typeof speedInputFingerprint>[0]['placements'],
): z.infer<typeof schemeV9Schema>['decisionEvidence'] {
  const speed = previous.decisionEvidence.speed
  if (!speed || speed.inputFingerprint !== legacySpeedInputFingerprint(previous))
    return previous.decisionEvidence
  return {
    ...previous.decisionEvidence,
    speed: {
      ...speed,
      inputFingerprint: speedInputFingerprint({ parameters: previous.parameters, placements }),
    },
  }
}

/** Переход проверяет исходный DTO, затем пропускает результат через читатель следующей версии. */
function migration<T>(
  schema: z.ZodType<T>,
  upgrade: (previous: T) => { schemaVersion: number },
  originalResponsible?: (previous: T) => readonly string[],
) {
  return schema.transform((previous) => ({
    scheme: parseStoredScheme(upgrade(previous)),
    responsible: originalResponsible?.(previous) ?? [],
  }))
}

const responsible = (value: { titleBlock: { responsible: string[] } }) =>
  value.titleBlock.responsible

const readers = {
  2: migration(schemeV2Schema, (previous) => ({ ...previous, schemaVersion: 4 }), responsible),
  3: migration(schemeV3Schema, (previous) => ({ ...previous, schemaVersion: 4 }), responsible),
  4: migration(
    schemeV4Schema,
    (previous) => ({
      ...previous,
      schemaVersion: 5,
      template: { ...previous.template, projectionVersion: 'draft-1' },
      signImages: { catalog: null, revisions: {} },
      parameters: {
        ...previous.parameters,
        signDistancesMetres: { ...previous.parameters.signDistancesMetres, n100: null, n50: null },
        ...defaultLegacyParameters,
      },
    }),
    responsible,
  ),
  5: migration(
    schemeV5Schema,
    (previous) => ({
      ...previous,
      schemaVersion: 6,
      titleBlock: upgradeTitleBlock(previous.titleBlock),
      reviewMarks: {},
    }),
    responsible,
  ),
  // До v7 значение скорости в населённом пункте не использовалось за его пределами.
  6: migration(schemeV6Schema, (previous) => {
    const { settlementSpeedKmh, ...parameters } = previous.parameters
    return {
      ...previous,
      schemaVersion: 7,
      parameters: {
        ...parameters,
        approachSpeedKmh: parameters.location === 'out' ? null : settlementSpeedKmh,
      },
    }
  }),
  7: migration(schemeV7Schema, (previous) => ({ ...previous, schemaVersion: 8 })),
  8: migration(schemeV8Schema, (previous) => ({ ...previous, schemaVersion: 9 })),
  9: migration(schemeV9Schema, (previous) => {
    const placements = adoptPostDistances(previous)
    return {
      ...previous,
      schemaVersion: 10,
      placements,
      decisionEvidence: carrySpeedEvidence(previous, placements),
    }
  }),
  // Дополнительные поля снимка ПУ-66 заполняются только при явной повторной привязке.
  10: migration(schemeV10Schema, (previous) => ({ ...previous, schemaVersion: 11 })),
  11: migration(schemeV11Schema, (previous) => ({
    ...previous,
    schemaVersion: 12,
    roadLayout: migrateRoadLayout(previous.source, previous.placements),
  })),
  12: migration(schemeV12Schema, (previous) => ({ ...previous, schemaVersion: 13 })),
  13: migration(schemeV13Schema, (previous) => ({ ...previous, schemaVersion: 14 })),
  14: migration(schemeV14Schema, (previous) => ({ ...previous, schemaVersion: 15 })),
  15: migration(schemeV15Schema, (previous) => ({ ...previous, schemaVersion: 16 })),
  16: migration(schemeV16Schema, (previous) => ({ ...previous, schemaVersion: 17 })),
  17: schemeSchema.transform((scheme) => ({ scheme, responsible: [] })),
}

export type StoredVersion = keyof typeof readers

export function isStoredVersion(version: unknown): version is StoredVersion {
  return typeof version === 'number' && Object.hasOwn(readers, version)
}

export function readProjectVersion(version: StoredVersion, value: unknown) {
  return readers[version].safeParse(value)
}

/** Точка чтения SQLite. Некорректная запись сохраняет ошибку валидации текущего формата. */
export function parseStoredScheme(value: unknown): Scheme {
  if (
    value &&
    typeof value === 'object' &&
    'schemaVersion' in value &&
    isStoredVersion(value.schemaVersion)
  )
    return readers[value.schemaVersion].parse(value).scheme
  return schemeSchema.parse(value)
}
