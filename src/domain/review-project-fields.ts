import type { ReviewFinding } from '../shared/review-finding'
import type { Scheme } from './model'

function isBlank(value: string): boolean {
  return value.trim().length === 0
}

type Field = readonly [label: string, value: string, path: string]

function missingFields(fields: ReadonlyArray<Field>): Field[] {
  return fields.filter(([, value]) => isBlank(value))
}

function labels(fields: ReadonlyArray<Field>): string {
  return fields.map(([label]) => label).join(', ')
}

export function projectFieldFindings({ parameters, titleBlock }: Scheme): ReviewFinding[] {
  const findings: ReviewFinding[] = []
  const place = missingFields([
    ['участок', parameters.locationText, 'parameters.locationText'],
    ['направление слева', parameters.directions.left, 'parameters.directions.left'],
    ['направление справа', parameters.directions.right, 'parameters.directions.right'],
  ])
  if (place.length) {
    findings.push({
      id: 'place',
      kind: 'fill',
      title: 'Место работ и направления',
      detail: `Не заполнено: ${labels(place)}.`,
      path: place[0]![2],
    })
  }

  const titleGroups: ReadonlyArray<{
    id: string
    title: string
    fields: ReadonlyArray<Field>
  }> = [
    {
      id: 'developer',
      title: 'Разработчик',
      fields: [
        ['организация', titleBlock.developer.organization, 'titleBlock.developer.organization'],
        ['должность', titleBlock.developer.position, 'titleBlock.developer.position'],
        ['ФИО', titleBlock.developer.name, 'titleBlock.developer.name'],
        ['дата', titleBlock.developer.date, 'titleBlock.developer.date'],
      ],
    },
    {
      id: 'work',
      title: 'Сведения о работах',
      fields: [
        ['организация', titleBlock.work.organization, 'titleBlock.work.organization'],
        ['описание', titleBlock.work.description, 'titleBlock.work.description'],
        ['период', titleBlock.work.period, 'titleBlock.work.period'],
      ],
    },
    {
      id: 'responsible',
      title: 'Ответственные',
      // Первый ответственный обязателен, второй проверяется, только если добавлен.
      fields: titleBlock.responsible.flatMap((person, index): Field[] => {
        const who = index === 0 ? 'первого' : 'второго'
        return [
          [`должность ${who}`, person.position, `titleBlock.responsible.${index}.position`],
          [`ФИО ${who}`, person.name, `titleBlock.responsible.${index}.name`],
          [`телефон ${who}`, person.phone, `titleBlock.responsible.${index}.phone`],
        ]
      }),
    },
    {
      id: 'approver',
      title: 'Утверждение владельцем дороги',
      fields: [
        ['должность', titleBlock.approver.position, 'titleBlock.approver.position'],
        ['организация', titleBlock.approver.organization, 'titleBlock.approver.organization'],
        ['ФИО', titleBlock.approver.name, 'titleBlock.approver.name'],
      ],
    },
    {
      id: 'agreement',
      title: 'Согласование с Госавтоинспекцией',
      fields: [
        ['должность', titleBlock.agreement.position, 'titleBlock.agreement.position'],
        ['ФИО', titleBlock.agreement.name, 'titleBlock.agreement.name'],
        ['год', titleBlock.agreement.year, 'titleBlock.agreement.year'],
      ],
    },
  ]
  for (const group of titleGroups) {
    const missing = missingFields(group.fields)
    if (missing.length) {
      findings.push({
        id: group.id,
        kind: 'fill',
        title: group.title,
        detail: `Не заполнено: ${labels(missing)}. Состав реквизитов проверьте для конкретного листа.`,
        path: missing[0]![2],
      })
    }
  }

  return findings
}
