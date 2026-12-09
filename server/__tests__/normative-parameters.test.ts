import { openTestApplication, type TestApplication } from './test-application'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { DocumentMeta } from '../../src/domain/normative-documents'
import { parameterDefinitions } from '../../src/domain/normative-parameters'
import { rulesFrom } from '../../src/domain/normative-rules'
import { applyDocumentUpload, previewDocumentUpload } from '../document-web-import'
import { confirmParameter, listParameterStates } from '../normative-parameters'
import { DocumentInUse } from '../documents/errors'
import { RevisionConflict } from '../storage-errors'
import { fictionalMethodology as methodology, textPdf } from './pdf-fixture'
import { createUnlinkedScheme } from '../../src/domain/create-scheme'
import { reviewScheme } from '../../src/domain/review-scheme'
import { markState, setMark, unmarkedChecks } from '../../src/domain/review-marks'

const directories: string[] = []
const stores: TestApplication[] = []
afterEach(() => {
  // На Windows открытый файл SQLite не даёт удалить временную папку.
  for (const store of stores.splice(0)) store.runtime.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const now = new Date('2031-03-01T12:00:00')

async function add(store: TestApplication, pdf: Buffer, meta: Partial<DocumentMeta>) {
  const body = {
    file: { name: 'uchebny.pdf', data: pdf.toString('base64') },
    meta: {
      code: 'ОДМ 218.6.019',
      edition: '2016',
      title: 'Учебная методика',
      kind: 'methodology' as const,
      effectiveFrom: '2016-01-01',
      amendsId: null,
      note: '',
      actualCheckedAt: '',
      ...meta,
    },
  }
  const preview = previewDocumentUpload(store.runtime.http.documents.importCommands, body, now)
  return (
    await applyDocumentUpload(
      store.runtime.http.documents.importCommands,
      { ...body, expectedFingerprint: preview.fingerprint },
      now,
    )
  ).document
}

function library() {
  const directory = mkdtempSync(join(tmpdir(), 'tod-parameters-'))
  directories.push(directory)
  const store = openTestApplication(join(directory, 'registry.sqlite'))
  stores.push(store)
  return store
}

const state = (states: Awaited<ReturnType<typeof listParameterStates>>, id: string) =>
  states.find((item) => item.id === id)!

describe('normative parameters from library documents', () => {
  it('keeps a PDD edition undated until explicitly dated and tracks amendments outside speed clauses', async () => {
    const store = library()
    const document = await add(
      store,
      textPdf([
        [
          'ПДД: вымышленный учебный документ',
          '10.2. Учебное условие с числом 61 км/ч.',
          '10.3. Учебные условия нескольких групп ТС.',
          '10.4. Учебные условия буксировки.',
        ],
      ]),
      { code: 'ПДД', edition: '2030-04-01', effectiveFrom: '' },
    )
    expect(
      state(await listParameterStates(store.runtime.http.parameters, now), 'pdd-speed-settlement')
        .status.kind,
    ).toBe('no-document')
    const dated = await add(
      store,
      textPdf([
        [
          'ПДД: другая вымышленная редакция',
          '10.2. Учебное условие с числом 62 км/ч.',
          '10.3. Учебные условия нескольких групп ТС.',
          '10.4. Учебные условия буксировки.',
        ],
      ]),
      { code: 'ПДД', edition: '2030-05-01', effectiveFrom: '2030-09-01' },
    )
    const definition = parameterDefinitions.find(
      (item) => item.id === 'pdd-speed-outside-conditions',
    )!
    if (definition.type !== 'table') throw new Error('Expected table')
    await confirmParameter(
      store.runtime.http.parameters,
      definition.id,
      {
        value: definition.fallback,
        confirmedBy: 'Учебный составитель',
        note: 'Учебная сверка всех условий',
        expectedDocumentId: dated.id,
      },
      now,
    )
    const before = rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
    expect(before.pddDocument?.id).toBe(dated.id)
    expect(before.confirmed[definition.id]).toBe(true)
    const amendment = await add(
      store,
      textPdf([['Вымышленное изменение', '6.15. Учебный порядок сигналов.']]),
      {
        code: 'Постановление № 1088',
        edition: '2031',
        effectiveFrom: '',
        amendsId: dated.id,
      },
    )
    const undated = rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
    expect(undated.confirmed[definition.id]).toBe(true)
    expect(undated.evidence[definition.id]).toBe(before.evidence[definition.id])
    const scheme = createUnlinkedScheme(
      {
        referenceId: 'Учебный ПДД',
        locationText: 'Учебный участок',
        directionLeft: 'А',
        directionRight: 'Б',
        frontMetres: '18',
        taperMetres: '10',
        bufferMetres: '10',
        speedStagesKmh: ['70', '50', '40'],
        location: 'out',
        approachSpeedKmh: '90',
        yellowTemporarySigns: false,
      },
      { rules: before },
    )
    const checked = setMark(
      scheme,
      reviewScheme(scheme, before),
      'pdd-speed',
      true,
      now.toISOString(),
    )
    expect(
      markState(
        checked,
        reviewScheme(checked, undated).find((item) => item.id === 'pdd-speed')!,
      ).status,
    ).toBe('marked')
    store.documentService.update(amendment.id, {
      code: amendment.code,
      edition: amendment.edition,
      title: amendment.title,
      kind: amendment.kind,
      effectiveFrom: '2031-01-01',
      amendsId: amendment.amendsId,
      note: amendment.note,
      actualCheckedAt: amendment.actualCheckedAt,
    })
    const after = rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
    expect(after.confirmed[definition.id]).toBe(false)
    expect(after.parameterBasis[definition.id]).toMatchObject({
      document: { id: dated.id, sha256: dated.sha256, effectiveFrom: '2030-09-01' },
      currentDocument: { id: dated.id },
      amendments: [{ id: amendment.id, sha256: amendment.sha256, effectiveFrom: '2031-01-01' }],
      confirmation: { documentLabel: 'ПДД-2030-05-01' },
    })
    expect(after.evidence[definition.id]).not.toBe(before.evidence[definition.id])
    expect(after.pddDocument?.id).not.toBe(document.id)
    expect(
      markState(
        checked,
        reviewScheme(checked, after).find((item) => item.id === 'pdd-speed')!,
      ).status,
    ).toBe('stale')
    store.documentService.update(amendment.id, {
      code: amendment.code,
      edition: amendment.edition,
      title: amendment.title,
      kind: amendment.kind,
      effectiveFrom: '2031-01-02',
      amendsId: amendment.amendsId,
      note: amendment.note,
      actualCheckedAt: amendment.actualCheckedAt,
    })
    const revised = rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
    expect(revised.confirmed[definition.id]).toBe(false)
    expect(revised.evidence[definition.id]).not.toBe(after.evidence[definition.id])
    store.documentService.update(dated.id, {
      code: dated.code,
      edition: dated.edition,
      title: dated.title,
      kind: dated.kind,
      effectiveFrom: '2032-01-01',
      amendsId: null,
      note: '',
      actualCheckedAt: '',
    })
    const noCurrent = rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
    expect(noCurrent.parameterBasis[definition.id]).toMatchObject({
      confirmed: false,
      currentDocument: null,
      document: { id: dated.id, sha256: dated.sha256, effectiveFrom: '2032-01-01' },
    })
  })
  it('requires a new traffic check after a relevant amendment, even after reconfirming the same value', async () => {
    const store = library()
    const document = await add(store, methodology(520), {})
    const who = { confirmedBy: 'Учебный составитель', note: '', expectedDocumentId: document.id }
    await confirmParameter(
      store.runtime.http.parameters,
      'odm-signs-hourly',
      { ...who, value: 260 },
      now,
    )
    let scheme = createUnlinkedScheme({
      referenceId: 'TEST-AMENDMENT',
      locationText: 'Учебный участок',
      directionLeft: 'А',
      directionRight: 'Б',
      frontMetres: '18',
      taperMetres: '10',
      bufferMetres: '10',
      speedStagesKmh: ['70', '50', '40'],
      location: 'out',
      approachSpeedKmh: '90',
      yellowTemporarySigns: false,
      workConditions: {
        kind: 'short',
        durationHours: 5,
        daylight: 'day',
        regulatorsPresent: true,
        sectionMetres: null,
      },
    })
    scheme.parameters.regulation = { ...scheme.parameters.regulation, mode: 'two', hourly: '300' }
    const original = rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
    scheme = setMark(scheme, reviewScheme(scheme, original), 'b34-traffic', true, now.toISOString())
    const traffic = (rules: typeof original) =>
      reviewScheme(scheme, rules).find((finding) => finding.id === 'b34-traffic')!

    await add(store, textPdf([['Учебное изменение: пункт 6.4.4 требует повторной сверки.']]), {
      code: 'Изменение № 1 к ОДМ 218.6.019',
      edition: '2031',
      effectiveFrom: '2031-01-01',
      amendsId: document.id,
    })
    const amended = rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
    expect(amended.signsHourly).toBe(original.signsHourly)
    expect(amended.sources).toEqual(original.sources)
    expect(amended.confirmed['odm-signs-hourly']).toBe(false)
    expect(markState(scheme, traffic(amended)).status).toBe('stale')
    expect(
      unmarkedChecks(scheme, reviewScheme(scheme, amended)).map((finding) => finding.id),
    ).toContain('b34-traffic')

    await confirmParameter(
      store.runtime.http.parameters,
      'odm-signs-hourly',
      { ...who, value: 260 },
      now,
    )
    const reconfirmed = rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
    expect(reconfirmed.confirmed['odm-signs-hourly']).toBe(true)
    expect(markState(scheme, traffic(reconfirmed)).status).toBe('stale')
    scheme = setMark(
      scheme,
      reviewScheme(scheme, reconfirmed),
      'b34-traffic',
      true,
      now.toISOString(),
    )
    expect(markState(scheme, traffic(reconfirmed)).status).toBe('marked')
    await confirmParameter(
      store.runtime.http.parameters,
      'peak-hour-share',
      {
        value: 0.1,
        confirmedBy: who.confirmedBy,
        note: 'Учебный подсчёт',
        expectedDocumentId: null,
      },
      now,
    )
    expect(
      markState(
        scheme,
        traffic(rulesFrom(await listParameterStates(store.runtime.http.parameters, now))),
      ).status,
    ).toBe('marked')
  })

  it('requires reconfirmation for an old clause in the same library document', async () => {
    const store = library()
    const document = await add(store, methodology(520), {})
    store.parameterConfirmations.add({
      parameterId: 'odm-signs-hourly',
      documentId: document.id,
      documentLabel: 'ОДМ 218.6.019-2016',
      clause: 'п. 5.4.4',
      page: 2,
      quote: '',
      fragment: '',
      value: 999,
      confirmedBy: 'Учебный составитель',
      confirmedAt: '2030-01-01',
      note: 'Учебное старое основание',
    })
    const states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, 'odm-signs-hourly').status.kind).toBe('changed')
    expect(state(states, 'odm-signs-hourly').confirmation?.value).toBe(999)
    expect(rulesFrom(states).signsHourly).toBe(250)
  })
  it('shows a stored table confirmation without a required row as not in force', async () => {
    const store = library()
    const document = await add(store, methodology(520), {})
    const definition = parameterDefinitions.find(
      (item) => item.id === 'odm-sign-distances-outside',
    )!
    if (definition.type !== 'table' || definition.source.kind !== 'table')
      throw new Error('Expected table')
    // Так могло быть записано до проверки строк: строки 1.25 нет, остальные изменены.
    store.parameterConfirmations.add({
      parameterId: definition.id,
      documentId: document.id,
      documentLabel: 'ОДМ 218.6.019-2016',
      clause: definition.source.clause,
      page: 2,
      quote: '',
      fragment: '',
      value: {
        'Первая ступень 3.24 и знак 3.20': '240',
        'Вторая ступень 3.24 и сужение 1.20': '140',
        'Знак скорости в зоне работ 3.24': '40',
      },
      confirmedBy: 'Учебный составитель',
      confirmedAt: '2030-01-01',
      note: 'стр. 2',
    })
    const states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, definition.id).status).toEqual({
      kind: 'invalid',
      problem:
        'Нет строки «Знак 1.25 «Дорожные работы»»: заполните её; подписи строк должны сохраняться.',
    })
    const rules = rulesFrom(states)
    expect(rules.confirmed[definition.id]).toBe(false)
    expect(rules.signDistances).toMatchObject({ d300: 300, d250: 250, d150: 150, d50: 50 })
  })

  it('quotes the GOST tables and invalidates confirmation when a relevant amendment takes effect', async () => {
    const store = library()
    const document = await add(
      store,
      textPdf([
        [
          'Таблица Д.1 - Учебная таблица сочетаний.',
          'Учебные строки проверяются составителем вручную.',
        ],
        ['Таблица И.1 - Учебный отгон.', 'На учебной дороге 14 м - с помощью знаков 2.6 и 2.7.'],
      ]),
      { code: 'ГОСТ Р 58350', kind: 'rules', edition: '2019', effectiveFrom: '2019-07-01' },
    )
    let states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, 'gost-work-traffic').quote?.page).toBe(1)
    expect(state(states, 'gost-work-traffic').suggestion).toBeNull()
    expect(state(states, 'odm-signs-taper').suggestion).toBe(14)
    const who = {
      confirmedBy: 'Учебный составитель',
      note: 'Сверены учебные сноски',
      expectedDocumentId: document.id,
    }
    await confirmParameter(
      store.runtime.http.parameters,
      'odm-signs-taper',
      { ...who, value: 14 },
      now,
    )
    await add(store, textPdf([['Учебное изменение к таблице И.1.']]), {
      code: 'Изменение № 1 к ГОСТ Р 58350',
      edition: '2031',
      effectiveFrom: '2031-01-01',
      amendsId: document.id,
    })
    states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, 'odm-signs-taper').status.kind).toBe('changed')
    expect(rulesFrom(states).confirmed['odm-signs-taper']).toBe(false)
    await confirmParameter(
      store.runtime.http.parameters,
      'odm-signs-taper',
      { ...who, value: 16 },
      now,
    )
    expect(
      state(await listParameterStates(store.runtime.http.parameters, now), 'odm-signs-taper').status
        .kind,
    ).toBe('confirmed')
    const traffic = parameterDefinitions.find((item) => item.id === 'gost-work-traffic')!
    await confirmParameter(
      store.runtime.http.parameters,
      traffic.id,
      { ...who, value: traffic.fallback },
      now,
    )
    await add(store, textPdf([['Учебное изменение пункта 6.1.3.']]), {
      code: 'Изменение № 2 к ГОСТ Р 58350',
      edition: '2033',
      effectiveFrom: '2031-02-01',
      amendsId: document.id,
    })
    expect(
      state(await listParameterStates(store.runtime.http.parameters, now), traffic.id).status.kind,
    ).toBe('changed')
    await add(store, textPdf([['Учебная поправка к пункту 4.1.']]), {
      code: 'Поправка к ГОСТ Р 58350',
      edition: '2032',
      effectiveFrom: '2031-02-01',
      amendsId: document.id,
    })
    expect(
      state(await listParameterStates(store.runtime.http.parameters, now), 'odm-signs-taper').status
        .kind,
    ).toBe('confirmed')
  })
  it('treats an amendment mentioning a figure as changing the values taken from it', async () => {
    const store = library()
    const document = await add(store, methodology(520), {})
    const who = {
      confirmedBy: 'Учебный составитель',
      note: 'Рисунок на учебной странице 2',
      expectedDocumentId: document.id,
    }
    await confirmParameter(
      store.runtime.http.parameters,
      'odm-b34-taper',
      { ...who, value: 10 },
      now,
    )
    await confirmParameter(
      store.runtime.http.parameters,
      'odm-zone-speed',
      { ...who, value: 40 },
      now,
    )
    let states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, 'odm-b34-taper').status.kind).toBe('confirmed')
    // Изменение рисунка Б.33 касается значений «рисунки Б.33 и Б.34», но не отвода рисунка Б.34.
    await add(store, textPdf([['Учебное изменение: рисунок Б.33 изложить в новой редакции.']]), {
      code: 'Изменение № 1 к ОДМ 218.6.019',
      edition: '2031',
      effectiveFrom: '2031-01-01',
      amendsId: document.id,
    })
    states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, 'odm-zone-speed').amendments).toEqual([
      'Изменение № 1 к ОДМ 218.6.019 (2031)',
    ])
    expect(state(states, 'odm-zone-speed').status.kind).toBe('changed')
    expect(state(states, 'odm-b34-taper').amendments).toEqual([])
    expect(state(states, 'odm-b34-taper').status.kind).toBe('confirmed')
    // Перечень и падеж: «на рисунках Б.32 и Б.34».
    await add(store, textPdf([['Учебная поправка: на рисунках Б.32 и Б.34 уточнить отвод.']]), {
      code: 'Поправка к ОДМ 218.6.019',
      edition: '2031',
      effectiveFrom: '2031-02-01',
      amendsId: document.id,
    })
    states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, 'odm-b34-taper').amendments).toEqual(['Поправка к ОДМ 218.6.019 (2031)'])
    expect(state(states, 'odm-b34-taper').status.kind).toBe('changed')
    expect(rulesFrom(states).confirmed['odm-b34-taper']).toBe(false)
  })

  it('quotes clauses of the current edition and suggests values from their text', async () => {
    const store = library()
    const document = await add(store, methodology(520), {})
    const states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, 'odm-signs-hourly')).toMatchObject({
      status: { kind: 'unconfirmed' },
      document: { id: document.id, label: 'ОДМ 218.6.019-2016' },
      quote: { page: 2 },
      suggestion: 260,
    })
    expect(state(states, 'odm-signs-hourly').quote!.text).toContain('менее 45 м')
    expect(state(states, 'odm-signs-length').suggestion).toBe(45)
    expect(state(states, 'odm-alternate-hourly').suggestion).toBe(520)
    expect(state(states, 'odm-signs-taper').status).toEqual({ kind: 'no-document' })
    expect(state(states, 'odm-regulator-distance').suggestion).toEqual({ '30': '12', '50': '34' })
    expect(state(states, 'gost-speed-step').status).toEqual({ kind: 'no-document' })
    expect(state(states, 'peak-hour-share').status).toEqual({ kind: 'unconfirmed' })
    expect(store.documentText.get(document.id)).toHaveLength(3)
    expect(rulesFrom(states).signsHourly).toBe(250)
  })

  it('prefers the PDD towing clause over a longer appendix clause with the same number', async () => {
    const store = library()
    await add(
      store,
      textPdf([
        [
          'ПДД: вымышленный учебный документ',
          '10.4. Транспортным средствам, буксирующим механические транспортные средства, разрешается движение со скоростью не более 50 км/ч.',
          '10.5. Учебный следующий пункт.',
        ],
        [
          'Приложение: вымышленный учебный текст',
          '10.4. Учебный пункт приложения с более длинным текстом, который не описывает буксировку механических транспортных средств и не содержит значения скорости.',
          '10.5. Учебный следующий пункт приложения.',
        ],
      ]),
      { code: 'ПДД', edition: '2030-04-01', effectiveFrom: '2030-04-01' },
    )
    const towing = state(
      await listParameterStates(store.runtime.http.parameters, now),
      'pdd-speed-towing',
    )
    expect(towing.quote?.page).toBe(1)
    expect(towing.quote?.text).toContain('буксирующим механические транспортные средства')
    expect(towing.suggestion).toBe(50)
  })

  it('records a confirmation with the quote and uses it in the rules', async () => {
    const store = library()
    const document = await add(store, methodology(520), {})
    await expect(
      confirmParameter(
        store.runtime.http.parameters,
        'odm-signs-hourly',
        { value: 260, confirmedBy: 'Учебный составитель', note: '', expectedDocumentId: 999 },
        now,
      ),
    ).rejects.toBeInstanceOf(RevisionConflict)
    const confirmation = await confirmParameter(
      store.runtime.http.parameters,
      'odm-signs-hourly',
      { value: 260, confirmedBy: 'Учебный составитель', note: '', expectedDocumentId: document.id },
      now,
    )
    expect(confirmation).toMatchObject({
      documentLabel: 'ОДМ 218.6.019-2016',
      clause: 'п. 6.4.4',
      page: 2,
      value: 260,
      confirmedAt: '2031-03-01',
    })
    const rules = rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
    expect(rules.signsHourly).toBe(260)
    expect(rules.confirmed['odm-signs-hourly']).toBe(true)
    await expect(
      confirmParameter(
        store.runtime.http.parameters,
        'odm-signs-hourly',
        { value: 0, confirmedBy: 'Учебный составитель', note: '', expectedDocumentId: document.id },
        now,
      ),
    ).rejects.toThrow('Допустимо')
    expect(() => store.deleteDocumentCommand.execute(document.id)).toThrow(DocumentInUse)
  })

  it('requires grounds for a compiler decision', async () => {
    const store = library()
    const input = { value: 0.1, confirmedBy: 'Учебный составитель', expectedDocumentId: null }
    await expect(
      confirmParameter(
        store.runtime.http.parameters,
        'peak-hour-share',
        { ...input, note: '' },
        now,
      ),
    ).rejects.toThrow('основание')
    await confirmParameter(
      store.runtime.http.parameters,
      'peak-hour-share',
      { ...input, note: 'Учебный подсчёт' },
      now,
    )
    const states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, 'peak-hour-share').status).toEqual({ kind: 'confirmed' })
    expect(rulesFrom(states).peakHourShare).toBe(0.1)
  })

  it('asks to reconfirm after a new edition and tells whether the clause changed', async () => {
    const store = library()
    const old = await add(store, methodology(520), {})
    const who = { confirmedBy: 'Учебный составитель', note: '', expectedDocumentId: old.id }
    await confirmParameter(
      store.runtime.http.parameters,
      'odm-signs-hourly',
      { ...who, value: 260 },
      now,
    )
    await confirmParameter(
      store.runtime.http.parameters,
      'odm-alternate-hourly',
      { ...who, value: 520 },
      now,
    )
    // Новая редакция: условие 6.4.4 то же (изменено только другое предложение), 6.4.2 другое.
    const next = await add(store, methodology(610, ' Учебное дополнение.'), {
      edition: '2030',
      effectiveFrom: '2030-01-01',
    })
    const states = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(states, 'odm-signs-hourly')).toMatchObject({
      status: { kind: 'same-text', previous: 'ОДМ 218.6.019-2016' },
      document: { id: next.id },
    })
    expect(state(states, 'odm-alternate-hourly')).toMatchObject({
      status: { kind: 'changed', previous: 'ОДМ 218.6.019-2016' },
      suggestion: 610,
    })
    const rules = rulesFrom(states)
    expect(rules.alternateHourly).toBe(520)
    expect(rules.confirmed['odm-alternate-hourly']).toBe(false)

    // Действующее изменение к новой редакции упоминает пункт 6.4.4.
    await add(store, textPdf([['Изменение учебное. Пункт 6.4.4 изложить в новой редакции.']]), {
      code: 'Изменение № 1 к ОДМ 218.6.019',
      edition: '2031',
      effectiveFrom: '2031-01-01',
      amendsId: next.id,
    })
    const amended = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(amended, 'odm-signs-hourly').amendments).toEqual([
      'Изменение № 1 к ОДМ 218.6.019 (2031)',
    ])
    expect(state(amended, 'odm-signs-taper').amendments).toEqual([])
  })

  it('tracks amendments № 1 and № 2 for the single warning clause 5.2.27', async () => {
    const store = library()
    const document = await add(
      store,
      textPdf([
        [
          '5.2.27. Учебный текст пункта: при краткосрочных работах знак 1.25 допускается устанавливать на расстоянии 10-15 м от места работ.',
        ],
      ]),
      { code: 'ГОСТ Р 52289', kind: 'rules', edition: '2019', effectiveFrom: '2020-01-01' },
    )
    const definition = parameterDefinitions.find(
      (item) => item.id === 'gost-single-warning-distance',
    )!
    await confirmParameter(
      store.runtime.http.parameters,
      definition.id,
      {
        value: definition.fallback,
        confirmedBy: 'Учебный составитель',
        note: 'Учебная сверка особого случая',
        expectedDocumentId: document.id,
      },
      now,
    )
    expect(
      rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
        .singleWarningDistance,
    ).toEqual([10, 15])
    const speedDefinition = parameterDefinitions.find(
      (item) => item.id === 'gost-single-warning-max-speed',
    )!
    await confirmParameter(
      store.runtime.http.parameters,
      speedDefinition.id,
      {
        value: 30,
        confirmedBy: 'Учебный составитель',
        note: 'Вымышленное значение для проверки механизма подтверждения, не норма',
        expectedDocumentId: document.id,
      },
      now,
    )
    expect(
      rulesFrom(await listParameterStates(store.runtime.http.parameters, now))
        .singleWarningMaxSpeedKmh,
    ).toBe(30)

    await add(store, textPdf([['Изменение 1: пункт 5.2.27 изложить в новой редакции.']]), {
      code: 'Изменение № 1 к ГОСТ Р 52289',
      edition: '2025',
      effectiveFrom: '2026-01-01',
      amendsId: document.id,
    })
    const first = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(first, definition.id).status.kind).toBe('changed')
    expect(state(first, speedDefinition.id).status.kind).toBe('changed')
    expect(state(first, definition.id).amendments).toEqual(['Изменение № 1 к ГОСТ Р 52289 (2025)'])

    await add(store, textPdf([['Изменение 2: уточнить пункт 5.2.27.']]), {
      code: 'Изменение № 2 к ГОСТ Р 52289',
      edition: '2026',
      effectiveFrom: '2026-07-01',
      amendsId: document.id,
    })
    const second = await listParameterStates(store.runtime.http.parameters, now)
    expect(state(second, definition.id).amendments).toEqual([
      'Изменение № 1 к ГОСТ Р 52289 (2025)',
      'Изменение № 2 к ГОСТ Р 52289 (2026)',
    ])
    const rules = rulesFrom(second)
    expect(rules.confirmed[definition.id]).toBe(false)
    expect(rules.parameterBasis[definition.id]?.amendments).toHaveLength(2)
    expect(rules.confirmed[speedDefinition.id]).toBe(false)
    expect(rules.parameterBasis[speedDefinition.id]?.amendments).toHaveLength(2)
  })
})
