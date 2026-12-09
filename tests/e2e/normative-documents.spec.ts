import { testOrigin } from '../test-origin'
import { expect, test, type Page } from './workspace-test'
import { textPdf } from '../../server/__tests__/pdf-fixture'
import type { ParameterState } from '../../src/domain/normative-parameters'

async function openDocuments(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await page.getByRole('button', { name: 'Нормативные документы', exact: true }).click()
  return page.locator('.library')
}

test('PDD identification separates the resolution date from edition and effective date', async ({
  page,
}) => {
  const library = await openDocuments(page)
  await library.locator('input[type="file"]').setInputFiles({
    name: 'synthetic.pdf',
    mimeType: 'application/pdf',
    buffer: textPdf([
      [
        'Постановление Правительства РФ от 23.10.1993 N 1090',
        '(ред. от 28.08.2026)',
        'О Правилах дорожного движения',
        'Вымышленный учебный фрагмент.',
      ],
    ]),
  })
  await expect(library.locator('.candidate')).toContainText('2026-08-28')
  await library.getByRole('button', { name: 'Использовать сведения', exact: true }).click()
  await expect(library.getByLabel('Обозначение', { exact: true })).toHaveValue('ПДД')
  await expect(library.getByLabel('Версия', { exact: true })).toHaveValue('2026-08-28')
  await expect(library.getByLabel('Дата введения в действие', { exact: true })).toHaveValue('')
  await expect(library).toContainText('не подтверждают вступление изменений в силу')
})

for (const variant of [
  {
    name: 'obsolete document',
    documentLabel: 'ОДМ 218.6.019-2016',
    clause: 'таблица И.1, примечание 3',
    suggestion: null,
    expected: '15',
  },
  {
    name: 'obsolete clause',
    documentLabel: 'ГОСТ Р 58350-2019',
    clause: 'п. 4.1.8.3',
    suggestion: null,
    expected: '15',
  },
  {
    name: 'current confirmation',
    documentLabel: 'ГОСТ Р 58350-2019',
    clause: 'таблица И.1, примечание 3',
    suggestion: null,
    expected: '99',
  },
  {
    name: 'new document suggestion',
    documentLabel: 'ОДМ 218.6.019-2016',
    clause: 'п. 4.1.8.3',
    suggestion: 17,
    expected: '17',
  },
]) {
  test(`the confirmation form uses ${variant.name} safely`, async ({ page }) => {
    const state: ParameterState = {
      id: 'odm-signs-taper',
      status: { kind: 'changed', previous: variant.documentLabel },
      document: { id: 2, label: 'ГОСТ Р 58350-2019', sha256: 'synthetic' },
      quote: null,
      suggestion: variant.suggestion,
      amendments: [],
      confirmation: {
        id: 1,
        parameterId: 'odm-signs-taper',
        documentId: 1,
        documentLabel: variant.documentLabel,
        clause: variant.clause,
        page: null,
        quote: '',
        fragment: '',
        value: 99,
        confirmedBy: 'Учебный составитель',
        confirmedAt: '2026-01-01',
        note: 'Учебное основание',
      },
    }
    await page.route('**/api/normative-parameters', (route) => route.fulfill({ json: [state] }))
    await page.goto('/')
    await page.getByRole('button', { name: 'Реестры', exact: true }).click()
    await page.getByRole('button', { name: 'Нормативные параметры', exact: true }).click()
    const item = page.locator('[data-parameter="odm-signs-taper"]')
    await expect(item.locator('.status').first()).toContainText(variant.documentLabel)
    await item.getByRole('button', { name: 'Проверить и подтвердить' }).click()
    await expect(item.getByLabel('Значение, м', { exact: true })).toHaveValue(variant.expected)
  })
}

test('an invalid table confirmation shows and prefills the prototype table in force', async ({
  page,
}) => {
  // Подтверждение без строки «Знак 1.25…», записанное до проверки строк: в действии прототип.
  const state: ParameterState = {
    id: 'odm-sign-distances-outside',
    status: {
      kind: 'invalid',
      problem:
        'Нет строки «Знак 1.25 «Дорожные работы»»: заполните её; подписи строк должны сохраняться.',
    },
    document: { id: 1, label: 'ОДМ 218.6.019-2016', sha256: 'synthetic' },
    quote: null,
    suggestion: null,
    amendments: [],
    confirmation: {
      id: 1,
      parameterId: 'odm-sign-distances-outside',
      documentId: 1,
      documentLabel: 'ОДМ 218.6.019-2016',
      clause: 'рисунки Б.33 и Б.34',
      page: 2,
      quote: '',
      fragment: '',
      value: {
        'Знак 1.25': '280',
        'Первая ступень 3.24 и знак 3.20': '240',
        'Вторая ступень 3.24 и сужение 1.20': '140',
        'Знак скорости в зоне работ 3.24': '40',
      },
      confirmedBy: 'Учебный составитель',
      confirmedAt: '2026-01-01',
      note: 'стр. 2',
    },
  }
  await page.route('**/api/normative-parameters', (route) => route.fulfill({ json: [state] }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await page.getByRole('button', { name: 'Нормативные параметры', exact: true }).click()
  const item = page.locator('[data-parameter="odm-sign-distances-outside"]')
  await expect(item.locator('.status').first()).toContainText('не действует')
  await expect(item.locator('.value').first()).toContainText('Знак 1.25 «Дорожные работы» → 300')
  await expect(item.locator('.value').first()).not.toContainText('240')
  await item.getByRole('button', { name: 'Проверить и подтвердить' }).click()
  const inputs = item.locator('table.rows input')
  await expect(inputs.first()).toBeVisible()
  const values = await inputs.evaluateAll((elements) =>
    elements.map((element) => (element as HTMLInputElement).value),
  )
  expect(values).toEqual(expect.arrayContaining(['Знак 1.25 «Дорожные работы»', '300', '250']))
  expect(values).not.toContain('240')
})

test('PDF title wins over filename; manual edits survive file changes and previews expire', async ({
  page,
}) => {
  const library = await openDocuments(page)
  const input = library.locator('input[type="file"]')
  const pdf = (code: string) => textPdf([[code, 'Вымышленный стандарт']])
  await input.setInputFiles({
    name: 'ГОСТ Р 90002-2021.pdf',
    mimeType: 'application/pdf',
    buffer: pdf('ГОСТ Р 90001-2020'),
  })
  await expect(library).toContainText('не совпадает с текстом PDF')
  await expect(
    library.getByRole('button', { name: 'Проверить документ', exact: true }),
  ).toBeDisabled()
  await library.getByRole('button', { name: 'Использовать сведения', exact: true }).click()
  await expect(library.getByLabel('Обозначение', { exact: true })).toHaveValue('ГОСТ Р 90001')
  await expect(library.getByLabel('Версия', { exact: true })).toHaveValue('2020')
  await library.getByLabel('Название', { exact: true }).fill('Название, уточнённое вручную')
  await library.getByRole('button', { name: 'Проверить документ', exact: true }).click()
  await expect(library.getByRole('button', { name: /Добавить в библиотеку/ })).toBeVisible()
  await library.getByLabel('Примечание', { exact: true }).fill('Ручная проверка')
  await expect(library.getByRole('button', { name: /Добавить в библиотеку/ })).toHaveCount(0)
  await input.setInputFiles({
    name: 'next.pdf',
    mimeType: 'application/pdf',
    buffer: pdf('ГОСТ Р 90003-2022'),
  })
  await expect(library.locator('.candidate')).toContainText('ГОСТ Р 90003')
  await expect(library.getByLabel('Обозначение', { exact: true })).toHaveValue('')
  await expect(library.getByLabel('Версия', { exact: true })).toHaveValue('')
  await expect(library.getByLabel('Название', { exact: true })).toHaveValue(
    'Название, уточнённое вручную',
  )
  await library.getByRole('button', { name: 'Заполнить вручную', exact: true }).click()
  await library.getByLabel('Обозначение', { exact: true }).fill('ГОСТ Р 90003')
  await library.getByLabel('Версия', { exact: true }).fill('2022')
  await library.getByRole('button', { name: 'Проверить документ', exact: true }).click()
  await expect(library.getByRole('button', { name: /Добавить в библиотеку/ })).toBeVisible()
})

test('a late identification response cannot replace the next file proposal', async ({ page }) => {
  let releaseFirst!: () => void
  let firstStarted!: () => void
  const gate = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })
  const started = new Promise<void>((resolve) => {
    firstStarted = resolve
  })
  await page.route('**/api/documents/identify', async (route) => {
    if (route.request().postDataJSON().file.name === 'old.pdf') {
      firstStarted()
      await gate
    }
    await route.continue()
  })
  const library = await openDocuments(page)
  const input = library.locator('input[type="file"]')
  await input.setInputFiles({
    name: 'old.pdf',
    mimeType: 'application/pdf',
    buffer: textPdf([['ОДМ 900.1.001-2020']]),
  })
  await started
  await input.setInputFiles({
    name: 'new.pdf',
    mimeType: 'application/pdf',
    buffer: textPdf([['ОДМ 900.1.002-2021']]),
  })
  await expect(library.locator('.candidate')).toContainText('ОДМ 900.1.002')
  const late = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/documents/identify') &&
      response.request().postDataJSON().file.name === 'old.pdf',
  )
  releaseFirst()
  await late
  await library.getByRole('button', { name: 'Использовать сведения', exact: true }).click()
  await expect(library.getByLabel('Обозначение', { exact: true })).toHaveValue('ОДМ 900.1.002')
})

test('a missing quote requires grounds before posting and a server rejection preserves the form', async ({
  page,
  request,
}) => {
  const headers = { Origin: testOrigin }
  const body = {
    file: {
      name: 'synthetic.pdf',
      data: textPdf([['Учебный документ без нужного пункта']]).toString('base64'),
    },
    meta: {
      code: 'ОДМ 218.6.019',
      edition: 'Учебная проверка отсутствующей цитаты',
      title: 'Учебная методика',
      kind: 'methodology',
      effectiveFrom: new Date().toISOString().slice(0, 10),
      amendsId: null,
      note: '',
      actualCheckedAt: '',
    },
  }
  const preview = await request.post('http://127.0.0.1:4100/api/documents/preview', {
    headers,
    data: body,
  })
  const plan = await preview.json()
  expect(
    (
      await request.post('http://127.0.0.1:4100/api/documents/apply', {
        headers,
        data: { ...body, expectedFingerprint: plan.fingerprint },
      })
    ).ok(),
  ).toBe(true)
  await page.goto('/')
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await page.getByRole('button', { name: 'Нормативные параметры', exact: true }).click()
  const box = page.locator('.parameters')
  const item = box.locator('[data-parameter="odm-signs-hourly"]')
  await box.getByLabel('Кто подтверждает (для журнала)').fill('Учебный составитель')
  await item.getByRole('button', { name: 'Проверить и подтвердить' }).click()
  const note = item.getByLabel('Примечание: страница и формулировка (обязательно)')
  let posted = 0
  await page.route('**/api/normative-parameters/odm-signs-hourly/confirm', async (route) => {
    posted++
    await route.fulfill({
      status: 400,
      json: {
        error: 'Допустимо другое учебное значение.',
        reason: 'invalid-value',
        field: 'value',
      },
    })
  })
  await item.getByLabel('Значение, авт/ч').fill('260')
  await item.getByRole('button', { name: 'Подтвердить значение' }).click()
  await expect(note).toHaveAttribute('aria-invalid', 'true')
  expect(posted).toBe(0)
  await note.fill('Учебная страница и проверенная формулировка')
  await item.getByRole('button', { name: 'Подтвердить значение' }).click()
  await expect(item.getByRole('alert')).toContainText('другое учебное значение')
  await expect(item.getByLabel('Значение, авт/ч')).toHaveValue('260')
  await expect(item.getByLabel('Значение, авт/ч')).toHaveAttribute('aria-invalid', 'true')
  await expect(note).toHaveValue('Учебная страница и проверенная формулировка')
  expect(posted).toBe(1)
})

test('a PDF added after preview requires a fresh check and the duplicate cannot be written', async ({
  page,
  request,
}) => {
  const library = await openDocuments(page)
  const input = library.locator('input[type="file"]')
  await input.setInputFiles({
    name: 'training.pdf',
    mimeType: 'application/pdf',
    buffer: textPdf([['ОДМ 900.1.099-2020', 'Вымышленный документ для проверки конфликта']]),
  })
  await library.getByRole('button', { name: 'Использовать сведения', exact: true }).click()
  const check = library.getByRole('button', { name: 'Проверить документ', exact: true })
  const response = page.waitForResponse((r) => r.url().endsWith('/api/documents/preview'))
  await check.click()
  const plan = await response
  const applied = await request.post('http://127.0.0.1:4100/api/documents/apply', {
    headers: { Origin: testOrigin },
    data: {
      ...plan.request().postDataJSON(),
      expectedFingerprint: (await plan.json()).fingerprint,
    },
  })
  expect(applied.ok()).toBe(true)
  const add = library.getByRole('button', { name: /Добавить в библиотеку/ })
  await add.click()
  await expect(library.getByRole('alert')).toContainText('Проверьте файл ещё раз')
  await expect(add).toHaveCount(0)
  await check.click()
  await expect(library.locator('.preview')).toContainText('Этот PDF уже есть в библиотеке')
  await expect(add).toBeDisabled()
  await input.setInputFiles([])
  await expect(library.locator('.preview')).toHaveCount(0)
  await expect(check).toBeDisabled()
})
