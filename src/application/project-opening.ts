import type { OpenProjectDocument } from './project-document'
import { importSchemeJson, storedFormatWarnings } from '../domain/import'
import type { Scheme } from '../domain/model'

export const PU66_LINKED_WARNING =
  'Локальная карточка ПУ-66 закреплена как снимок; её актуальность нужно проверить.'

export function importProjectDocument(text: string, fileName: string): OpenProjectDocument {
  const result = importSchemeJson(text)
  return {
    result,
    fileName,
    revision: null,
    modified: false,
    selectedPlacementId: result.scheme.placements[0]?.id ?? null,
  }
}

export function newProjectDocument(scheme: Scheme): OpenProjectDocument | null {
  if (scheme.crossing.source !== 'local-pu66') return null
  return {
    result: {
      scheme,
      format: 'scheme-v11',
      warnings: [
        PU66_LINKED_WARNING,
        scheme.placements.length
          ? 'Черновая расстановка собрана. Сверьте знаки, расстояния и условия работ перед выпуском.'
          : 'Вариант выбран по длине фронта работ, нормативная проверка и расстановка знаков не выполнены.',
      ],
    },
    fileName: 'Новый проект · не сохранён',
    revision: null,
    modified: true,
    selectedPlacementId: null,
  }
}

export function storedProjectDocument(
  scheme: Scheme,
  revision: number,
  storedSchemaVersion?: number,
): OpenProjectDocument {
  return {
    result: {
      scheme,
      format: 'scheme-v11',
      warnings: [
        'Схема не прошла нормативную проверку.',
        ...(storedSchemaVersion !== undefined
          ? storedFormatWarnings(storedSchemaVersion, scheme)
          : []),
      ],
    },
    fileName: `Сохранённый проект · версия ${revision}`,
    revision,
    modified: false,
    selectedPlacementId: scheme.placements[0]?.id ?? null,
  }
}
