import { describe, expect, it } from 'vitest'
import { parameterDefinition } from '../normative-parameters'
import { confirmationStatus } from '../parameter-confirmation'
import { rulesFrom } from '../normative-rules'
import type { ParameterConfirmation, ParameterState } from '../parameter-state'

const parameter = parameterDefinition('odm-signs-hourly')!
const record: ParameterConfirmation = {
  id: 8,
  parameterId: parameter.id,
  documentId: 1,
  documentLabel: 'ОДМ 218.6.019-2030',
  clause: 'п. 6.4.4',
  page: 1,
  quote: 'Учебное условие',
  fragment: 'учебное условие',
  value: 260,
  confirmedBy: 'Составитель',
  confirmedAt: '2030-01-03',
  note: '',
}
const current = { id: 1, fragment: record.fragment, hasQuote: true }

describe('определение статуса подтверждения', () => {
  it('учитывает редакцию, совпадение фрагмента и наличие цитаты в новой редакции', () => {
    const previous = record.documentLabel
    expect(confirmationStatus(parameter, record, current)).toEqual({ kind: 'confirmed' })
    expect(
      confirmationStatus(parameter, record, { ...current, fragment: 'другое условие' }),
    ).toEqual({ kind: 'changed', previous })
    expect(confirmationStatus(parameter, record, { ...current, id: 2 })).toEqual({
      kind: 'same-text',
      previous,
    })
    expect(confirmationStatus(parameter, record, { ...current, id: 2, hasQuote: false })).toEqual({
      kind: 'changed',
      previous,
    })
    expect(
      confirmationStatus(
        parameter,
        { ...record, fragment: '' },
        { ...current, id: 2, fragment: '' },
      ),
    ).toEqual({ kind: 'changed', previous })
    expect(confirmationStatus(parameter, { ...record, clause: 'другой пункт' }, current)).toEqual({
      kind: 'changed',
      previous: previous + ', другой пункт',
    })
  })

  it('учитывает отсутствие редакции, отсутствие записи и непригодное значение', () => {
    expect(confirmationStatus(parameter, { ...record, value: 0 }, null)).toEqual({
      kind: 'no-document',
    })
    expect(confirmationStatus(parameter, null, current)).toEqual({ kind: 'unconfirmed' })
    expect(confirmationStatus(parameter, { ...record, value: 0 }, current).kind).toBe('invalid')
  })

  it('проверяет решение составителя без редакции документа', () => {
    const decision = parameterDefinition('project-front-limit')!
    const entry = {
      ...record,
      parameterId: decision.id,
      documentId: null,
      documentLabel: '',
      clause: '',
      value: 45,
    }
    expect(confirmationStatus(decision, null, null)).toEqual({ kind: 'unconfirmed' })
    expect(confirmationStatus(decision, entry, null)).toEqual({ kind: 'confirmed' })
    expect(confirmationStatus(decision, { ...entry, value: 0 }, null).kind).toBe('invalid')
  })
})

describe('проекция нормативных правил', () => {
  it('сохраняет значение прежней редакции и различает источники при одинаковом тексте', () => {
    const oldDocument = { id: 1, label: record.documentLabel, sha256: 'a'.repeat(64) }
    const document = { id: 2, label: 'ОДМ 218.6.019-2031', sha256: 'b'.repeat(64) }
    const amendment = { id: 3, label: 'Учебное изменение', sha256: 'c'.repeat(64) }
    const state: ParameterState = {
      id: parameter.id,
      status: { kind: 'same-text', previous: oldDocument.label },
      document,
      confirmationDocument: oldDocument,
      amendments: [amendment.label],
      amendmentDocuments: [amendment],
      quote: null,
      suggestion: null,
      confirmation: record,
      sourceFingerprint: 'd'.repeat(64),
    }
    const rules = rulesFrom([state])
    const basis = rules.parameterBasis[parameter.id]!
    expect(rules.signsHourly).toBe(260)
    expect(rules.confirmed[parameter.id]).toBe(false)
    expect(basis).toMatchObject({
      value: 260,
      confirmed: false,
      document: oldDocument,
      currentDocument: document,
      amendments: [amendment],
    })
    const revised = rulesFrom([{ ...state, sourceFingerprint: 'e'.repeat(64) }])
    expect(revised.signsHourly).toBe(rules.signsHourly)
    expect(revised.evidence[parameter.id]).not.toBe(rules.evidence[parameter.id])
    expect(revised.parameterBasis[parameter.id]!.fingerprint).not.toBe(basis.fingerprint)
  })
})
