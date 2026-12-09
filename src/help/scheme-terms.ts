import { anchorLabels } from '../domain/placement-labels'
export const dimensionTerms = {
  taper: [
    'Отвод (отгон)',
    'Участок плавного сужения проезжей части перед рабочей зоной. В ОДМ он называется отгоном.',
  ],
  buffer: ['Буфер', 'Продольная зона между концом отвода и началом фронта работ.'],
  front: ['Фронт работ', 'Длина рабочей зоны вдоль дороги. Отгон и буфер учитываются отдельно.'],
} satisfies Record<string, [string, string]>
export type SchemePoint = Exclude<keyof typeof anchorLabels, 'abs'>
export type SchemeTerm = keyof typeof dimensionTerms | SchemePoint
export function termMeaning(term: SchemeTerm) {
  if (term === 'taper' || term === 'buffer' || term === 'front') return dimensionTerms[term][1]
  return anchorLabels[term]
}
