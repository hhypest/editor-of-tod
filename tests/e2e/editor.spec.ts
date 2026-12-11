import { testOrigin } from '../test-origin'
import { tabTo, expectWorkplaceToFit } from './workplace-keyboard'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Page } from './workspace-test'
import { zipSync } from 'fflate'
import { PNG } from 'pngjs'
import { createSampleWorkbook, sampleCards } from '../../scripts/generate-pu66-samples'
import {
  fictionalMethodology,
  fictionalSignStandard,
  textPdf,
} from '../../server/__tests__/pdf-fixture'
import { createUnlinkedScheme } from '../../src/domain/create-scheme'
import { exportSchemeJson, importSchemeJson } from '../../src/domain/import'
import { reviewScheme } from '../../src/domain/review-scheme'
import { setMark } from '../../src/domain/review-marks'
import { rebuildTemplatePlacements } from '../../src/domain/template-placements'
import { parameterDefinitions } from '../../src/domain/normative-parameters'
import { rulesFrom } from '../../src/domain/normative-rules'
import type { ParameterState } from '../../src/domain/parameter-state'

const api = 'http://127.0.0.1:4100'
const origin = testOrigin

/** Книги генерируются один раз: новая генерация отличается байтами и дала бы новую версию. */
let sampleFiles: Promise<Array<{ name: string; data: string }>> | undefined

/** Импортирует четыре вымышленные карточки ПУ-66; повторный вызов ничего не меняет. */
async function importSampleCards(request: APIRequestContext): Promise<void> {
  sampleFiles ??= Promise.all(
    sampleCards.slice(0, 4).map(async (card) => ({
      name: card.filename,
      data: (await createSampleWorkbook({ ...card, length: 40 })).toString('base64'),
    })),
  )
  const files = await sampleFiles
  const headers = { Origin: origin }
  const preview = await request.post(`${api}/api/pu66/import/preview`, {
    headers,
    data: { files },
  })
  expect(preview.ok()).toBe(true)
  const plan = await preview.json()
  if (!plan.added && !plan.updated) return
  const applied = await request.post(`${api}/api/pu66/import/apply`, {
    headers,
    data: { files, expectedFingerprint: plan.fingerprint },
  })
  expect(applied.ok()).toBe(true)
}

/**
 * Загружает вымышленный каталог знаков с версией (один нарисованный PNG 1.25): без каталога
 * с версией печать и выпуск листа заблокированы. Повторная загрузка того же архива допустима,
 * поэтому сценарий не зависит от того, запускался ли до него другой.
 */
async function importSampleSignCatalog(request: APIRequestContext): Promise<void> {
  const image = new PNG({ width: 8, height: 8 })
  image.data.fill(255)
  const png = PNG.sync.write(image)
  const archive = Buffer.from(
    zipSync({ 'PNG с номером/1.25.png': png, 'PNG без номера/1.25.png': png }),
  )
  const signs = {
    archive: { name: 'synthetic.zip', data: archive.toString('base64') },
    documentCode: 'УЧЕБНЫЙ ИСТОЧНИК',
    edition: 'демо',
    pdf: null,
  }
  const headers = { Origin: origin }
  const preview = await request.post(`${api}/api/signs/import/preview`, { headers, data: signs })
  expect(preview.ok()).toBe(true)
  const plan = await preview.json()
  const applied = await request.post(`${api}/api/signs/import/apply`, {
    headers,
    data: { ...signs, expectedFingerprint: plan.fingerprint },
  })
  expect(applied.ok()).toBe(true)
}

/** Вкладка «Новый проект»: при наличии сохранённых проектов стартовая вкладка — «Мои проекты». */
async function openNewProjectTab(page: Page): Promise<void> {
  await page
    .getByRole('group', { name: 'Способ открытия проекта' })
    .getByRole('button', { name: 'Новый проект' })
    .click()
}

/** Выбирает карточку ПУ-66 по км и пк и заполняет обязательные условия новой схемы. */
async function fillNewProject(
  page: Page,
  search: string,
  key: string,
  sizes = { taper: '10' },
  location: 'Вне населённого пункта' | 'В населённом пункте' = 'Вне населённого пункта',
): Promise<void> {
  await openNewProjectTab(page)
  await page.getByLabel('Поиск карточки').fill(search)
  await page.getByLabel('Локальная карточка').selectOption(key)
  await expect(page.getByText('Будет закреплено в проекте')).toBeVisible()
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await page.getByLabel('Фронт работ, м').fill('18')
  await page.getByLabel('Отвод, м').fill(sizes.taper)
  await page.getByLabel('Буфер, м').fill('10')
  await page.getByLabel(location).check()
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await page.locator('[data-field="parameters.workConditions.kind"]:visible').selectOption('short')
  await page.locator('[data-field="parameters.workConditions.durationHours"]:visible').fill('5')
  await page
    .locator('[data-field="parameters.workConditions.daylight"]:visible')
    .selectOption('day')
  await page.locator('[data-field="parameters.workConditions.regulatorsPresent"]:visible').check()
}

test('without PU-66 cards a new project cannot be started', async ({ page }) => {
  await page.route('**/api/pu66', (route) => route.fulfill({ json: [] }))
  await page.goto('/')
  await openNewProjectTab(page)
  const blocked = page.locator('.blocked')
  await expect(blocked).toContainText('начать новый проект невозможно')
  await expect(page.getByRole('button', { name: 'Создать проект без сборки' })).toHaveCount(0)
  await expect(page.getByLabel('Фронт работ, м')).toHaveCount(0)
  await blocked.getByRole('button', { name: 'Импортировать ПУ-66' }).click()
  await expect(page.getByRole('heading', { name: 'Локальные реестры' })).toBeVisible()

  await page.unroute('**/api/pu66')
  await page.route('**/api/pu66', (route) => route.abort())
  await page.reload()
  await openNewProjectTab(page)
  await expect(page.locator('.blocked')).toContainText('реестр ПУ-66 недоступен')
  await expect(page.getByRole('button', { name: 'Создать проект без сборки' })).toHaveCount(0)
})

test('recalculates the variant from the front and permits explicitly staffed signal replacement', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Назад', exact: true }).click()
  await page.getByLabel('Фронт работ, м').fill('21,5')
  await expect(page.getByRole('status').filter({ hasText: 'По длине фронта' })).toContainText(
    'Б.34',
  )
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('249')
  await page.locator('[data-field="parameters.workConditions.sectionMetres"]:visible').fill('50')
  await expect(page.locator('.advice').getByRole('heading')).toContainText('два регулировщика')
  await page.locator('[data-field="parameters.workConditions.sectionMetres"]:visible').fill('41,5')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('298')
  await page.locator('[data-field="parameters.workConditions.regulatorsPresent"]:visible').uncheck()
  await expect(page.locator('.advice')).toContainText('Подтвердите постоянное присутствие')
  await page.locator('[data-field="parameters.workConditions.regulatorsPresent"]:visible').check()
  await page.getByLabel('Регулирование Б.34').selectOption('two')
  const front = page
    .getByRole('heading', { name: 'Зона Б.34', exact: true })
    .locator('..')
    .getByLabel('Фронт работ, м', { exact: true })
  await front.fill('31')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('heading', { name: 'Зона Б.33', exact: true })).toBeVisible()
  await page
    .getByRole('heading', { name: 'Зона Б.33', exact: true })
    .locator('..')
    .getByLabel('Фронт работ, м', { exact: true })
    .fill('21,5')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('heading', { name: 'Зона Б.34', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Взять фронт из п. 8 ПУ-66' }).click()
  await expect(
    page
      .getByRole('heading', { name: 'Зона Б.33', exact: true })
      .locator('..')
      .getByLabel('Фронт работ, м', { exact: true }),
  ).toHaveValue('40')
  await expect(page.getByLabel('Вид фронта работ')).toHaveValue('solid')
  await expect(page.getByRole('heading', { name: 'Зона Б.33', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Выбрать Б.34 с частичным фронтом' }).click()
  await expect(page.getByRole('heading', { name: 'Зона Б.34', exact: true })).toBeVisible()
  await expect(page.getByLabel('Вид фронта работ')).toHaveValue('part')
  await expect(
    page.getByLabel('Вид фронта работ').locator('option[value="solid"]'),
  ).toHaveAttribute('disabled', '')
  await page
    .getByRole('heading', { name: 'Условия и решение составителя' })
    .scrollIntoViewIfNeeded()
  await page.screenshot({ path: test.info().outputPath('partial-b34.png') })
  // Повторная подстановка сразу возвращает сплошной фронт. Частичный выбирается явно.
  await page.getByRole('button', { name: 'Взять фронт из п. 8 ПУ-66' }).click()
  await page.getByRole('button', { name: 'Выбрать Б.34 с частичным фронтом' }).click()
  await expect(page.getByRole('heading', { name: 'Зона Б.34', exact: true })).toBeVisible()
  await expect(page.getByLabel('Вид фронта работ')).toHaveValue('part')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('320')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('heading', { name: 'Зона Б.34', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Выбрать Б.33 со сплошным фронтом' }).click()
  await expect(page.getByRole('heading', { name: 'Зона Б.33', exact: true })).toBeVisible()
  await expect(page.getByLabel('Вид фронта работ')).toHaveValue('solid')
})

test('new project: form edits apply, review opens, and console stays clean', async ({
  page,
  request,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByText('Дополнительно', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Размеры и параметры схемы' })).toBeVisible()
  await page.locator('[data-field="parameters.signDistancesMetres.d250"]').fill('240')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(page.getByRole('heading', { name: 'Реквизиты листа и согласования' })).toBeVisible()
  await expect(page.locator('.print-host .dimension-label').nth(2)).toHaveText('18')
  expect(errors).toEqual([])
})

test('settlement road-name hint changes location only after explicit confirmation', async ({
  page,
  request,
}) => {
  const card = { ...sampleCards[0]!, road: 'ул. Учебная' }
  const file = {
    name: card.filename,
    data: (await createSampleWorkbook({ ...card, length: 40 })).toString('base64'),
  }
  const preview = await request.post(`${api}/api/pu66/import/preview`, {
    headers: { Origin: origin },
    data: { files: [file] },
  })
  expect(preview.ok()).toBe(true)
  const plan = await preview.json()
  const applied = await request.post(`${api}/api/pu66/import/apply`, {
    headers: { Origin: origin },
    data: { files: [file], expectedFingerprint: plan.fingerprint },
  })
  expect(applied.ok()).toBe(true)

  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Назад', exact: true }).click()
  const hint = page.locator('[data-test="settlement-suggestion"]')
  await expect(hint).toContainText('предположение')
  await expect(page.getByLabel('Вне населённого пункта')).toBeChecked()
  await expect(page.getByLabel('В населённом пункте')).not.toBeChecked()
  await hint.getByRole('button', { name: 'Подтвердить: в населённом пункте' }).click()
  await expect(page.getByLabel('В населённом пункте')).toBeChecked()
  await expect(hint).toHaveCount(0)
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await page.getByText('Скорости и оформление знаков', { exact: true }).click()
  await expect(page.getByLabel('Разрешённая скорость на подходе, км/ч')).toHaveValue('60')

  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await expect(page.locator('[data-field="parameters.location"]')).toHaveValue('in')
  await page.locator('[data-field="parameters.location"]').selectOption('out')
  const editHint = page.locator('[data-test="settlement-suggestion"]')
  await expect(editHint).toBeVisible()
  await expect(page.locator('[data-field="parameters.location"]')).toHaveValue('out')
  await editHint.getByRole('button', { name: 'Подтвердить: в населённом пункте' }).click()
  await expect(page.locator('[data-field="parameters.location"]')).toHaveValue('in')
  await expect(page.locator('[data-field="parameters.location"]')).toHaveValue('in')
})

test('review findings move focus to the first empty field', async ({ page, request }) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '36 км 1 пк', '90003:36:1', { taper: '8' })
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  const findings = page.locator('li', { hasText: 'Место работ и направления' })
  await findings.getByRole('link', { name: 'Перейти' }).click()
  await expect(page.locator('[data-field="parameters.locationText"]')).toBeFocused()
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await page
    .locator('li', { hasText: 'Утверждение владельцем дороги' })
    .getByRole('link', { name: 'Перейти' })
    .click()
  await expect(page.locator('[data-field="titleBlock.approver.position"]')).toBeFocused()

  // Group findings have no field: navigation focuses the destination heading.
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await page
    .locator('li', { hasText: 'Размерная цепочка рисунка' })
    .getByRole('link', { name: 'Перейти' })
    .click()
  await expect(page.locator('#details-title')).toBeFocused()
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await page
    .locator('li', { hasText: 'Условия движения для Б.34' })
    .getByRole('link', { name: 'Перейти' })
    .click()
  await expect(page.locator('#placements-title')).toBeFocused()

  // Незавершённая правка объекта блокирует форму: переход объясняет причину и ведёт к правке.
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await page.getByRole('button', { name: 'Добавить надпись' }).click()
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await page
    .locator('li', { hasText: 'Место работ и направления' })
    .getByRole('link', { name: 'Перейти' })
    .click()
  await expect(page.getByRole('status').filter({ hasText: 'правка объекта' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Знаки и объекты', level: 1 })).toBeVisible()
})

test('B.34 regulation hint with unconfirmed parameters explains the rules but cannot be applied', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3', { taper: '15' })
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  const advice = page.locator('.advice')
  await expect(advice).toContainText('требуется проверка условий')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('180')
  await expect(advice.getByRole('heading')).toContainText('неподтверждёнными параметрами')
  await expect(advice.getByRole('heading')).toContainText('знаки приоритета 2.6/2.7')
  await expect(advice.getByRole('button')).toHaveCount(0)
  await expect(page.getByLabel('Регулирование Б.34')).toHaveValue('auto')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('300')
  await page.getByLabel('Прямой участок; регулировщик виден с обоих концов рабочей зоны').check()
  await expect(advice.getByRole('heading')).toContainText('один регулировщик')
  await expect(advice).toContainText('Не подтверждены: Наибольшая продолжительность')
  await expect(advice).not.toContainText('Профиль регулирования')
  await expect(advice).toContainText('«Нормативные параметры»')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('250')
  await expect(advice.getByRole('heading')).toContainText('один регулировщик')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('501')
  await expect(advice.getByRole('heading')).toContainText('два регулировщика')
  await expect(advice).toContainText('Сверьте применимость')
  await expect(page.getByLabel('Регулирование Б.34')).toHaveValue('auto')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('180')
  await page
    .getByRole('heading', { name: 'Зона Б.34', exact: true })
    .locator('..')
    .getByLabel('Фронт работ, м', { exact: true })
    .fill('25')
  await expect(advice.getByRole('heading')).toContainText('два регулировщика')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('915')
  await page.getByLabel('Регулирование Б.34').selectOption('one')
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(
    page.locator('li', { hasText: 'Условия движения для Б.34' }).getByLabel('Проверено'),
  ).toBeDisabled()
})

test('restores applied edits and unapplied fields after the window closes', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '48 км 5 пк', '90004:48:5', undefined, 'В населённом пункте')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByText('Дополнительно', { exact: true }).click()
  const n100 = page.locator('[data-field="parameters.signDistancesMetres.n100"]')
  const n50 = page.locator('[data-field="parameters.signDistancesMetres.n50"]')
  await n100.fill('90')
  await page.keyboard.press('Tab')
  await n50.fill('45,')
  await expect(page.locator('.save-state')).toContainText('копия восстановления записана')

  const recovery = await (await request.get(`${api}/api/recovery`)).json()
  const sessionId = recovery.find(
    (item: { referenceId: string }) => item.referenceId === '90004:48:5',
  )?.sessionId
  expect(sessionId).toBeTruthy()
  expect(
    (await (await request.get(`${api}/api/projects`)).json()).some(
      (item: { referenceId: string }) => item.referenceId === '90004:48:5',
    ),
  ).toBe(false)

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Копии восстановления' })).toBeVisible()
  await page
    .locator('li', { hasText: '90004:48:5' })
    .getByRole('button', { name: 'Восстановить' })
    .click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await expect(n100).toHaveValue('90')
  await expect(n50).toHaveValue('45,')
  await expect(page.locator('.save-state')).toContainText('Неприменённый ввод')
  await n50.fill('45')
  await n50.press('Enter')
  await page.getByRole('button', { name: 'Сохранить проект' }).click()
  await expect(page.locator('.save-state')).toHaveText('Сохранён')
  expect(
    (await (await request.get(`${api}/api/recovery`)).json()).some(
      (item: { sessionId: string }) => item.sessionId === sessionId,
    ),
  ).toBe(false)
  const saved = (await (await request.get(`${api}/api/projects`)).json()).find(
    (item: { referenceId: string }) => item.referenceId === '90004:48:5',
  )
  expect(saved.revision).toBe(1)
  expect(
    (await (await request.get(`${api}/api/projects/${saved.id}`)).json()).scheme.parameters
      .signDistancesMetres,
  ).toMatchObject({ n100: 90, n50: 45 })
})

test('title fields keep invalid input across stages and undo only the completed phone edit', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '36 км 1 пк', '90003:36:1', { taper: '8' })
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  const review = page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ })
  await review.click()
  const add = page.getByRole('button', { name: 'Добавить второго ответственного' })
  await add.click()
  const phone = page.locator('[data-field="titleBlock.responsible.1.phone"]')
  const name = page.locator('[data-field="titleBlock.responsible.1.name"]')
  await name.fill('Учебный ответственный')
  await phone.fill('900')
  await phone.press('Tab')
  await expect(
    page.getByRole('alert').filter({ hasText: 'Телефон ответственного № 2' }),
  ).toBeVisible()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await review.click()
  await expect(phone).toHaveValue('+7 (900')
  await phone.fill('9000000000')
  await phone.press('Enter')
  await page.getByText('Действия с проектом', { exact: true }).click()
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  await expect(phone).toHaveValue('')
  await expect(name).toHaveValue('Учебный ответственный')
  await page.getByRole('button', { name: 'Повторить действие', exact: true }).click()
  await expect(name).toHaveValue('Учебный ответственный')
  await expect(phone).toHaveValue('+7 (900) 000-00-00')
  await page.getByRole('button', { name: 'Убрать второго ответственного' }).click()
  await expect(add).toBeVisible()
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  await expect(phone).toHaveValue('+7 (900) 000-00-00')
})

test('a project saved with B.33 at 30 m opens as is and switches the variant only on request', async ({
  page,
}) => {
  const scheme = createUnlinkedScheme(
    {
      referenceId: 'TEST-VARIANT',
      locationText: 'Учебный участок',
      directionLeft: 'А',
      directionRight: 'Б',
      frontMetres: '31',
      taperMetres: '8',
      bufferMetres: '15',
      speedStagesKmh: ['70', '50', '40'],
      location: 'out',
      approachSpeedKmh: '90',
      yellowTemporarySigns: false,
    },
    { id: randomUUID(), now: '2026-10-12T10:00:00.000Z' },
  )
  // Так сохранялись проекты при прежнем правиле «30 м и более — Б.33».
  scheme.parameters.workZones.b33!.workMetres = 30
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: `variant-${randomUUID()}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(exportSchemeJson(scheme)),
  })
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await expect(page.getByRole('heading', { name: 'Зона Б.33', exact: true })).toBeVisible()
  const warning = page.locator('[data-variant-mismatch]')
  await expect(warning).toContainText('нужен Б.34')
  await warning.getByRole('button', { name: 'Сменить вариант на Б.34' }).click()
  await expect(page.getByRole('heading', { name: 'Зона Б.34', exact: true })).toBeVisible()
  await expect(warning).toHaveCount(0)
  await expect(
    page
      .getByRole('heading', { name: 'Зона Б.34', exact: true })
      .locator('..')
      .getByLabel('Фронт работ, м', { exact: true }),
  ).toHaveValue('30')
})

test('two windows protect a live copy, transfer it after closing and send the legacy source only once', async ({
  page,
  context,
  request,
}) => {
  const scheme = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
  const fileName = `two-windows-${randomUUID()}.json`
  const writes: Array<Record<string, unknown>> = []
  page.on('request', (call) => {
    if (call.method() === 'PUT' && call.url().includes('/api/recovery/'))
      writes.push(call.postDataJSON())
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: fileName,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(scheme)),
  })
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  const field = page.locator('[data-field="parameters.approachSpeedKmh"]')
  await field.fill('45,')
  await field.blur()
  await expect(page.locator('.save-state')).toContainText('копия восстановления записана')
  await field.fill('46,')
  await field.blur()
  await expect.poll(() => writes.length).toBe(2)
  await expect(page.locator('.save-state')).toContainText('копия восстановления записана')
  const firstScheme = writes[0]!.scheme as typeof scheme
  expect(firstScheme.source).toHaveProperty('originalJson')
  expect(writes[1]!.sourceSha256).toMatch(/^[a-f0-9]{64}$/)
  expect((writes[1]!.scheme as typeof scheme).source).not.toHaveProperty('originalJson')
  const list = await (await request.get(`${api}/api/recovery`)).json()
  const copy = list.find((item: { fileName: string }) => item.fileName === fileName)
  const firstOwner = writes[0]!.ownerId
  expect(firstOwner).toEqual(expect.any(String))
  expect(firstOwner).not.toBe(copy.sessionId)
  expect(writes[1]).toMatchObject({ sessionId: copy.sessionId, ownerId: firstOwner })
  const second = await context.newPage()
  await second.goto('/')
  const row = second.locator('li', { hasText: fileName })
  await expect(row).toContainText('открыта в другом окне')
  await expect(row.getByRole('button', { name: 'Восстановить', exact: true })).toBeDisabled()
  await expect(row.getByRole('button', { name: 'Удалить копию', exact: true })).toBeDisabled()
  expect((await request.get(`${api}/api/recovery/${copy.sessionId}`)).status()).toBe(409)
  expect(
    (
      await request.post(`${api}/api/recovery/${copy.sessionId}/claim`, {
        headers: { Origin: origin },
        data: { ownerId: randomUUID(), expectedVersion: copy.version },
      })
    ).status(),
  ).toBe(409)
  // Navigation closes the old editor lifecycle and sends the same release as a normal reload.
  await page.reload()
  await expect
    .poll(async () => {
      const records = await (await request.get(`${api}/api/recovery`)).json()
      return records.find((item: { sessionId: string }) => item.sessionId === copy.sessionId)
        ?.active
    })
    .toBe(false)
  await second.reload()
  const claim = second.waitForRequest(
    (call) =>
      call.method() === 'POST' && call.url().endsWith('/api/recovery/' + copy.sessionId + '/claim'),
  )
  const nextWrite = second.waitForRequest(
    (call) => call.method() === 'PUT' && call.url().endsWith('/api/recovery/' + copy.sessionId),
  )
  await row.getByRole('button', { name: 'Восстановить', exact: true }).click()
  const secondOwner = (await claim).postDataJSON().ownerId
  expect(secondOwner).toEqual(expect.any(String))
  expect(secondOwner).not.toBe(firstOwner)
  expect(secondOwner).not.toBe(copy.sessionId)
  expect((await nextWrite).postDataJSON()).toMatchObject({
    sessionId: copy.sessionId,
    ownerId: secondOwner,
  })
  await second.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await expect(second.locator('[data-field="parameters.approachSpeedKmh"]')).toHaveValue('46,')
  await expect(second.locator('.save-state')).toContainText('копия восстановления записана')
  await page.reload()
  const transferred = page.locator('li', { hasText: fileName })
  await expect(transferred).toContainText('открыта в другом окне')
  await expect(
    transferred.getByRole('button', { name: 'Восстановить', exact: true }),
  ).toBeDisabled()
  await second.close()
})

test('cancelled JSON download retains the recovery copy and unsaved state', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '24 км 7 пк', '90002:24:7')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await expect(page.locator('.save-state')).toContainText('Копия восстановления записана')
  const before = await (await request.get(`${api}/api/recovery`)).json()
  await page.getByText('Действия с проектом', { exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать файл проекта' }).click()
  await (await download).cancel()
  await expect(page.locator('.save-state')).toContainText('сохраните версию')
  expect(await (await request.get(`${api}/api/recovery`)).json()).toEqual(before)
  // Пока копия не записана, даже после экспорта сохраняется предупреждение при закрытии.
  await page.route('**/api/recovery/**', (route) => route.abort())
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByText('Дополнительно', { exact: true }).click()
  await page.locator('[data-field="parameters.signDistancesMetres.d50"]').fill('45')
  await page.keyboard.press('Tab')
  await expect(page.locator('.save-state')).toContainText('Копия восстановления не записана')
  const secondDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать файл проекта' }).click()
  await (await secondDownload).cancel()
  expect(
    await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }),
  ).toBe(true)
})

test('returning online retries failed recovery with unapplied input and no project save', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '24 км 7 пк', '90002:24:7')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await expect(page.locator('.save-state')).toContainText('Копия восстановления записана')
  await page.route('**/api/recovery/*', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.continue(),
  )
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByText('Дополнительно', { exact: true }).click()
  const distance = page.locator('[data-field="parameters.signDistancesMetres.d50"]')
  await distance.fill('43,')
  await expect(page.locator('.save-state')).toContainText('Копия восстановления не записана')
  await page.unroute('**/api/recovery/*')
  const requests: { sessionId: string; ownerId: string }[] = []
  page.on('request', (req) => {
    if (req.method() === 'PUT' && /\/api\/recovery\//.test(req.url()))
      requests.push(req.postDataJSON())
  })
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.locator('.save-state')).toContainText(
    'Неприменённый ввод · копия восстановления записана',
  )
  await expect(distance).toHaveValue('43,')
  await expect(page.getByRole('button', { name: 'Сохранить проект', exact: true })).toBeDisabled()
  // The actual PUT, including pending input, has reached SQLite; a status-only change is insufficient.
  const copies = await (await request.get(`${api}/api/recovery`)).json()
  expect(requests).toHaveLength(1)
  const { sessionId, ownerId } = requests[0]!
  expect(copies.some((copy: { sessionId: string }) => copy.sessionId === sessionId)).toBe(true)
  const snapshot = await (
    await request.get(`${api}/api/recovery/${sessionId}?ownerId=${ownerId}`)
  ).json()
  expect(snapshot.detailsDraft.parameters.signDistancesMetres.d50).toBe('43,')
  expect(snapshot.scheme.parameters.signDistancesMetres.d50).not.toBe(43)
})

test('newer v1 JSON retains the zone fraction and resolves settlement markers', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл' }).click()
  const fixture = readFileSync('tests/fixtures/legacy-v1-new-fields.json')
  await page.locator('#scheme-file').setInputFiles({
    name: 'anonymized-v1.json',
    mimeType: 'application/json',
    buffer: fixture,
  })
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(page.locator('.print-host .placed-object')).toHaveCount(4)
  await expect(page.locator('.print-host .object-caption').first()).toContainText('100 м')
  await expect(page.locator('.print-host')).not.toContainText('{n100}')
  expect(errors).toEqual([])
})

test('imports synthetic station PU-66 and a generated PNG ZIP through the local API', async ({
  request,
  page,
}) => {
  const station = sampleCards[4]!
  const file = {
    name: station.filename,
    data: (await createSampleWorkbook(station)).toString('base64'),
  }
  const headers = { Origin: origin }
  const preview = await request.post(`${api}/api/pu66/import/preview`, {
    headers,
    data: { files: [file] },
  })
  expect(preview.ok()).toBe(true)
  const plan = await preview.json()
  expect(plan.added).toBe(1)
  const applied = await request.post(`${api}/api/pu66/import/apply`, {
    headers,
    data: { files: [file], expectedFingerprint: plan.fingerprint },
  })
  expect(applied.ok()).toBe(true)
  await importSampleSignCatalog(request)
  await page.goto('/')
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Локальные реестры' })).toBeVisible()
  expect((await (await request.get(`${api}/api/signs`)).json()).length).toBe(1)
  expect(
    (await (await request.get(`${api}/api/pu66`)).json()).some((card: { referenceId: string }) =>
      card.referenceId.startsWith('ст.'),
    ),
  ).toBe(true)
})

test('creates a project from a PU-66 card found by kilometre and picket', async ({
  request,
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await importSampleCards(request)

  await page.goto('/')
  await openNewProjectTab(page)
  const next = page.getByRole('button', { name: 'Далее', exact: true })
  const back = page.getByRole('button', { name: 'Назад', exact: true })
  await expect(next).toBeDisabled()
  await page.getByLabel('Поиск карточки').fill('24 км 7 пк')
  await expect(page.getByText(/Найдено: 1 из \d+/)).toBeVisible()
  await page.getByLabel('Локальная карточка').selectOption('90002:24:7')
  await expect(page.locator('#new-scheme-title ~ form .preview')).toContainText('90002:24:7')
  await next.click()
  await expect(next).toBeDisabled()
  await page.getByLabel('В населённом пункте').check()
  await page.getByLabel('Фронт работ, м').fill('18')
  await page.getByLabel('Отвод, м').fill('10')
  await page.getByLabel('Буфер, м').fill('10')
  await next.click()
  await page.getByText('Скорости и оформление знаков', { exact: true }).click()
  await expect(page.getByLabel('Разрешённая скорость на подходе, км/ч')).toHaveValue('60')
  await page.locator('[data-field="parameters.workConditions.kind"]:visible').selectOption('short')
  await page.locator('[data-field="parameters.workConditions.durationHours"]:visible').fill('5')
  await page.locator('[data-field="parameters.workConditions.regulatorsPresent"]:visible').check()
  await page.getByLabel('Способ пропуска для Б.34').selectOption('two')
  const build = page.getByRole('button', { name: 'Создать и собрать схему' })
  await build.click()
  await expect(page.getByRole('alert')).toContainText('интенсивность')
  await back.click()
  await expect(page.getByLabel('Фронт работ, м')).toHaveValue('18')
  await back.click()
  await expect(page.getByLabel('Поиск карточки')).toHaveValue('24 км 7 пк')
  await next.click()
  await page.getByLabel('Вне населённого пункта').check()
  await next.click()
  await page.getByText('Скорости и оформление знаков', { exact: true }).click()
  await expect(page.getByLabel('Разрешённая скорость на подходе, км/ч')).toHaveValue('90')
  await expect(page.getByLabel('Первая ступень 3.24')).toHaveValue('70')
  await expect(page.getByLabel('Вторая ступень 3.24')).toHaveValue('50')
  await expect(page.getByLabel('Способ пропуска для Б.34')).toHaveValue('two')
  await page.getByLabel('Интенсивность в двух направлениях, авт./ч').fill('550')
  await build.click()
  const sheet = page.locator('#project-sheet-preview')
  await expect(sheet).toBeFocused()
  await expect(sheet.locator('.sheet-paper')).toBeInViewport()
  await expect(sheet).toContainText('Учебная дорога Б')
  await expect(sheet.locator('[data-object-id] use[href$="-reg"]')).toHaveCount(2)
  await page.getByRole('button', { name: /Исходные данные.*Переезд/ }).click()
  const cards = await (await request.get(`${api}/api/pu66`)).json()
  const card = cards.find((item: { referenceId: string }) => item.referenceId === '90002:24:7')
  await expect(
    page.getByText(`локальная версия № ${card.revision}`, { exact: false }),
  ).toBeVisible()
  await expect(page.locator('.opening-notes')).toContainText('Локальная карточка ПУ-66 закреплена')
  await expect(page.locator('.opening-notes')).not.toContainText('введён вручную')
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(page.locator('.print-host')).toContainText('Учебная дорога Б')
  await expect(page.locator('.print-host')).toContainText('Условная станция Юг')
  await expect(page.locator('.print-host')).toContainText('Учебный участок Юг')
  await expect(page.locator('.print-host')).toContainText('нечётного направления 450')
  await expect(page.locator('.print-host')).toContainText('чётного 420')
  await expect(page.locator('.print-host')).toContainText('чётного 430')
  expect(errors).toEqual([])
})

test('a full PU-66 front builds B.33 at creation and starts the next wizard at card selection', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Назад', exact: true }).click()
  await page.getByLabel('Фронт работ, м').fill('41')
  await expect(page.getByRole('button', { name: 'Далее', exact: true })).toBeDisabled()
  await expect(page.getByText('Фронт работ превышает 40 м', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Взять фронт из п. 8 ПУ-66' }).click()
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await expect(page.getByText('Для Б.33 предусмотрены два регулировщика.')).toBeVisible()
  await page.getByRole('button', { name: 'Создать и собрать схему' }).click()
  const sheet = page.locator('#project-sheet-preview')
  await expect(sheet).toBeFocused()
  await expect(sheet.locator('.placed-object.reg')).toHaveCount(2)
  await expect(sheet.locator('.placed-object.sign-post').first()).toBeVisible()
  await page.getByRole('button', { name: 'Проекты', exact: true }).click()
  await openNewProjectTab(page)
  await expect(page.getByRole('combobox', { name: /Локальная карточка/ })).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Далее', exact: true })).toBeDisabled()
})

test('leaving the form while the card is re-read cancels project creation', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  let calls = 0
  let release: () => void = () => undefined
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/pu66/*/scheme', async (route) => {
    calls += 1
    if (calls === 2) await held
    await route.continue()
  })
  await page.goto('/')
  await openNewProjectTab(page)
  await page.getByLabel('Поиск карточки').fill('24 км 7 пк')
  await page.getByLabel('Локальная карточка').selectOption('90002:24:7')
  await expect(page.getByText('Будет закреплено в проекте')).toBeVisible()
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await page.getByLabel('Фронт работ, м').fill('18')
  await page.getByLabel('Отвод, м').fill('10')
  await page.getByLabel('Буфер, м').fill('10')
  await page.getByLabel('Вне населённого пункта').check()
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await page.locator('[data-field="parameters.workConditions.kind"]:visible').selectOption('short')
  await page.locator('[data-field="parameters.workConditions.durationHours"]:visible').fill('5')
  await page
    .locator('[data-field="parameters.workConditions.daylight"]:visible')
    .selectOption('day')
  await page.locator('[data-field="parameters.workConditions.regulatorsPresent"]:visible').check()
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await expect.poll(() => calls).toBe(2)
  await page.getByRole('button', { name: 'Открыть файл' }).click()
  release()
  await page.getByRole('button', { name: 'Новый проект' }).click()
  await expect(page.getByRole('alert')).toContainText('Создание проекта отменено')
  await expect(page.getByText(/локальная версия № 1/)).toHaveCount(0)
})

test('release checklist fits beside A4 and opens the exact field and object', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const scheme = importSchemeJson(
    readFileSync('tests/fixtures/legacy-b34-manual.json', 'utf8'),
  ).scheme
  const post = scheme.placements.find((p) => p.kind === 'sign-post')!
  post.position = { ...post.position, anchor: 'abs', offsetXSvg: 4900 }
  post.distance = null
  scheme.parameters.location = 'auto'
  scheme.titleBlock.developer.organization = ''
  await page.goto('/')
  await page
    .getByRole('group', { name: 'Способ открытия проекта' })
    .getByRole('button', { name: 'Открыть файл' })
    .click()
  await page.locator('#scheme-file').setInputFiles({
    name: 'Учебный проект.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportSchemeJson(scheme)),
  })
  const review = page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ })
  await review.click()
  const checklist = page.getByRole('navigation', { name: 'Чек-лист выпуска' })
  const steps = checklist.getByRole('listitem')
  await expect(steps).toHaveCount(3)
  const paper = page.locator('.print-host .sheet-paper')
  const box = (await paper.boundingBox())!
  expect(box.width).toBeGreaterThan(600)
  expect(box.y).toBeLessThan(400)
  const last = (await steps.last().boundingBox())!
  expect(last.x + last.width).toBeLessThan(box.x)
  expect(last.y + last.height).toBeLessThan(768)
  // 1366 × 768 при масштабе браузера 125 %.
  await page.setViewportSize({ width: 1092, height: 614 })
  const compact = (await steps.last().boundingBox())!
  expect(compact.y + compact.height).toBeLessThan(614)
  await page.setViewportSize({ width: 1366, height: 768 })
  await checklist.getByRole('button', { name: 'Заполнить реквизиты' }).click()
  await expect(page.locator('[data-field="titleBlock.developer.organization"]')).toBeFocused()
  await checklist.getByRole('link', { name: 'К ручным проверкам' }).click()
  await expect(page.locator('#manual-review-title')).toBeFocused()
  await checklist.getByRole('link', { name: 'Посмотреть условия выпуска' }).click()
  await expect(page.locator('#release-controls')).toBeFocused()
  await page
    .locator('.release-issue', { hasText: 'Укажите, находится ли место работ' })
    .getByRole('button')
    .click()
  await expect(page.locator('[data-field="parameters.location"]')).toBeFocused()
  await review.click()
  await page
    .getByRole('button', { name: 'К объекту № ' + post.id, exact: true })
    .first()
    .click()
  const choice = page.locator('[data-placement-choice="' + post.id + '"]')
  await expect(choice).toBeFocused()
  await expect(choice).toHaveAttribute('aria-pressed', 'true')
  await review.click()
  await page.setViewportSize({ width: 390, height: 844 })
  const narrow = (await paper.boundingBox())!
  expect(narrow.x + narrow.width).toBeLessThanOrEqual(390)
  expect((await steps.last().boundingBox())!.y).toBeLessThan(narrow.y)
})

test('release sheet drops the draft mark and downloads a PNG', async ({ page, request }) => {
  const pddState: ParameterState = {
    id: 'pdd-speed-settlement',
    document: { id: 999, label: 'ПДД-2030-01-01', sha256: 'a'.repeat(64) },
    status: { kind: 'unconfirmed' },
    quote: null,
    suggestion: null,
    confirmation: null,
    amendments: [],
  }
  await page.route('**/api/normative-parameters', (route) => route.fulfill({ json: [pddState] }))
  await importSampleCards(request)
  // Каталог с версией нужен для выпуска; раньше его оставлял предыдущий сценарий.
  await importSampleSignCatalog(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByLabel('Регулирование Б.34').selectOption('two')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('300')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  const host = page.locator('.print-host')
  await expect(host.locator('.draft-mark')).toHaveCount(1)
  // CR-02: выбраны два регулировщика, на листе их нет — пункт нельзя принять отметкой.
  const regulators = page.locator('.checks li', { hasText: 'Регулировщики на листе' })
  await expect(regulators).toContainText('на листе регулировщиков: 0 из 2')
  await expect(regulators.getByLabel('Проверено')).toBeDisabled()
  await expect(host.getByLabel(/Я проверил лист/)).toBeDisabled()
  // Один регулировщик на прямом участке и один объект на листе: пункт исчезает.
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByLabel('Регулирование Б.34').selectOption('one')
  await page.getByLabel('Прямой участок; регулировщик виден с обоих концов рабочей зоны').check()
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await page.getByRole('button', { name: 'Добавить регулировщика' }).click()
  await page.getByRole('button', { name: 'Создать объект' }).click()
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(regulators).toHaveCount(0)
  // Выпуск недоступен, пока не отмечены пункты «Проверить вручную».
  await expect(host.getByLabel(/Я проверил лист/)).toBeDisabled()
  await expect(host).toContainText('не отмечены пункты «Проверить вручную»')
  const checks = page.locator('.checks li')
  const total = await checks.count()
  const checklist = page.getByRole('navigation', { name: 'Чек-лист выпуска' })
  const progress = checklist.getByRole('progressbar')
  await expect(progress).toHaveAttribute('max', String(total))
  expect(total).toBeGreaterThan(1)
  for (let index = 0; index < total; index++) {
    await checks.nth(index).getByLabel('Проверено').check()
    await expect(checks.nth(index)).toHaveClass(/marked/)
  }
  await expect(page.getByRole('heading', { name: /отмечено (\d+) из \1/ })).toBeVisible()
  await expect(progress).toHaveAttribute('value', String(total))
  await expect(checklist).toContainText('Лист можно подтвердить')
  // Снятая отметка снова закрывает выпуск.
  await checks.last().getByLabel('Проверено').uncheck()
  await expect(host.getByLabel(/Я проверил лист/)).toBeDisabled()
  await checks.last().getByLabel('Проверено').check()
  await host.getByLabel(/Я проверил лист/).check()
  await expect(checklist).toContainText('Выпуск подтверждён')
  await expect(host.getByRole('heading', { name: 'Выпускной лист A4' })).toBeVisible()
  await expect(host.locator('.draft-mark')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  await expect(host).toHaveClass(/native-print-blocked/)
  await page.emulateMedia({ media: 'print' })
  await expect(host.locator('.preview-scroll')).toBeHidden()
  await expect(host.locator('.native-print-note')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await page.emulateMedia({ media: 'screen' })
  // The checked print button obtains a one-use permit; subsequent native print has none.
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'))
      document.documentElement.dataset.testPrintCompleted = 'true'
    }
  })
  await host.getByRole('button', { name: 'Печать листа A4' }).click()
  // Preparation checks the local sources asynchronously; wait for the permitted call itself.
  await expect(page.locator('html')).toHaveAttribute('data-test-print-completed', 'true')
  await expect(host).not.toHaveClass(/native-print-blocked/)
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  await expect(host).toHaveClass(/native-print-blocked/)
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  const download = page.waitForEvent('download')
  await host.getByRole('button', { name: 'Скачать PNG' }).click()
  const file = await download
  // Имя файла с кириллицей проверяется модульным тестом: Chromium в контейнере без русской
  // локали отдаёт его как «download».
  const bytes = readFileSync((await file.path())!)
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([3528, 2495])
  await expect(checklist).toContainText('Можно дополнить на бумаге')
  // The cached rules are insufficient if the fresh read fails before printing.
  await page.evaluate(() => {
    delete document.documentElement.dataset.testPrintCompleted
  })
  await page.route(
    '**/api/normative-parameters',
    (route) => route.fulfill({ status: 503, body: 'offline' }),
    { times: 1 },
  )
  await host.getByRole('button', { name: 'Печать листа A4' }).click()
  await expect(host.getByRole('alert')).toContainText('повторно проверить нормативные параметры')
  await expect(page.locator('html')).not.toHaveAttribute('data-test-print-completed', 'true')
  await expect(host.getByLabel(/Я проверил лист/)).not.toBeChecked()
  await host.getByLabel(/Я проверил лист/).check()
  // Another process excluded the source after this page loaded. Output must recheck it,
  // cancel the release download and show the same new status in the shared checklist.
  await page.route('**/api/pu66/**/status', (route) =>
    route.fulfill({
      json: {
        referenceId: '90001:12:3',
        excluded: true,
        successorKey: null,
        event: {
          id: 901,
          action: 'exclude',
          date: '2026-10-02',
          actor: 'Учебный составитель',
          reason: 'closed',
          comment: 'Учебное исключение перед выпуском',
          successorKey: null,
          cardRevision: 1,
          recordedAt: '2026-10-02T10:00:00.000Z',
        },
      },
    }),
  )
  let unexpectedDownloads = 0
  page.on('download', () => unexpectedDownloads++)
  await host.getByRole('button', { name: 'Скачать PNG' }).click()
  await expect(host.getByRole('alert')).toContainText('Статус карточки изменился')
  await expect(page.locator('[data-check="pu66-status"]')).toContainText(
    'Учебное исключение перед выпуском',
  )
  await expect(host.locator('.draft-mark')).toHaveCount(1)
  expect(unexpectedDownloads).toBe(0)
})

test('release requires distances, objects, location and type size but allows paper requisites', async ({
  page,
}) => {
  const pddDocument = { id: 999, label: 'ПДД-2030-01-01', sha256: 'a'.repeat(64) }
  const pddState: ParameterState = {
    id: 'pdd-speed-settlement',
    document: pddDocument,
    status: { kind: 'unconfirmed' },
    quote: null,
    suggestion: null,
    confirmation: null,
    amendments: [],
  }
  await page.route('**/api/normative-parameters', (route) => route.fulfill({ json: [pddState] }))
  const pddRules = rulesFrom([pddState])
  const png = new PNG({ width: 8, height: 8 })
  png.data.fill(255)
  await page.route('**/api/signs', (route) =>
    route.fulfill({ json: [{ code: '1.25', width: 8, height: 8, revision: 1 }] }),
  )
  await page.route('**/api/signs/catalog', (route) =>
    route.fulfill({ json: { documentCode: 'УЧЕБНЫЙ', edition: 'демо', id: 1 } }),
  )
  // Адрес изображения содержит и `cache`, и `rev` (`signImageUrl`): шаблон без параметров
  // запроса, иначе запрос уходит на сервер и сценарий зависит от каталога предыдущих.
  await page.route('**/api/signs/1.25/image?*', (route) =>
    route.fulfill({ contentType: 'image/png', body: PNG.sync.write(png) }),
  )
  await page.route('**/api/signs/1.25/metadata?rev=1', (route) =>
    route.fulfill({ json: { code: '1.25', revision: 1, width: 8, height: 8 } }),
  )
  const base = importSchemeJson(
    readFileSync('tests/fixtures/legacy-b34-manual.json', 'utf8'),
  ).scheme
  base.parameters.regulation = { ...base.parameters.regulation, mode: 'two', hourly: '300' }
  base.parameters.workConditions = {
    kind: 'short',
    durationHours: 5,
    daylight: 'day',
    regulatorsPresent: true,
    sectionMetres: null,
  }
  base.parameters.workZones.b34 = {
    ...base.parameters.workZones.b34!,
    workMetres: 18,
    taperMetres: 10,
    bufferMetres: 10,
  }
  const originalPost = base.placements.find((p) => p.kind === 'sign-post')!
  // Два регулировщика по раскладке шаблона: без них выпуск закрыт независимо от отметок.
  const twoRegulators = rebuildTemplatePlacements({
    ...base,
    parameters: { ...base.parameters, location: 'out', signSize: 'II' },
    placements: [],
  })
    .scheme.placements.filter((p) => p.kind === 'element' && p.elementKind === 'reg')
    .map((p, index) => ({ ...p, id: 900 + index }))
  for (const variant of ['distance', 'objects', 'location', 'type-out', 'type-in', 'ready']) {
    let scheme = {
      ...base,
      parameters: {
        ...base.parameters,
        location:
          variant === 'location'
            ? ('auto' as const)
            : variant === 'type-in'
              ? ('in' as const)
              : ('out' as const),
        signSize: variant.startsWith('type-') ? ('auto' as const) : ('II' as const),
        signDistancesMetres: {
          ...base.parameters.signDistancesMetres,
          d50: variant === 'distance' ? null : 50,
        },
      },
      placements:
        variant === 'objects'
          ? []
          : [
              {
                ...originalPost,
                signIds: ['1.25'],
                distanceLabel: '{d50}',
                position: { ...originalPost.position, anchor: 'abs' as const, offsetXSvg: 300 },
              },
              ...twoRegulators,
            ],
      signImages: {
        catalog: { documentCode: 'УЧЕБНЫЙ', edition: 'демо', id: 1 },
        revisions: { '1.25': 1 },
      },
      reviewMarks: {},
      nextPlacementId: 902,
    }
    const findings = reviewScheme(scheme, pddRules)
    // Пункты с блокировкой отметить нельзя: без объектов это и регулировщики на листе.
    for (const finding of findings.filter((f) => f.kind === 'verify' && !f.markBlocked))
      scheme = setMark(scheme, findings, finding.id, true) as typeof scheme
    await page.goto('/')
    await page
      .getByRole('group', { name: 'Способ открытия проекта' })
      .getByRole('button', { name: 'Открыть файл' })
      .click()
    await page.locator('#scheme-file').setInputFiles({
      name: 'synthetic-release.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(scheme)),
    })
    await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
    const host = page.locator('.print-host')
    const release = host.getByLabel(/Я проверил лист/)
    if (variant === 'ready') {
      await expect(release).toBeEnabled()
      await release.check()
      await expect(host.locator('.draft-mark')).toHaveCount(0)
      const download = page.waitForEvent('download')
      await host.getByRole('button', { name: 'Скачать PNG' }).click()
      expect((await download).suggestedFilename()).not.toContain('черновик')
    } else {
      await expect(release).toBeDisabled()
      await expect(host.locator('.draft-mark')).toHaveCount(1)
    }
  }
})

test('sign pin reset is visible across stages, undo, redo and a different project', async ({
  page,
}) => {
  page.on('dialog', (dialog) => dialog.accept())
  await page.route('**/api/signs', (route) =>
    route.fulfill({ json: [{ code: '1.25', width: 8, height: 8, revision: 1 }] }),
  )
  await page.route('**/api/signs/catalog', (route) =>
    route.fulfill({ json: { id: 1, documentCode: 'УЧЕБНЫЙ', edition: '2030' } }),
  )
  const base = importSchemeJson(
    readFileSync('tests/fixtures/legacy-b34-manual.json', 'utf8'),
  ).scheme
  const post = base.placements.find((item) => item.kind === 'sign-post')!
  let scheme: typeof base = {
    ...base,
    id: randomUUID(),
    placements: [{ ...post, signIds: ['1.25'] }],
    signImages: {
      catalog: { id: 1, documentCode: 'УЧЕБНЫЙ', edition: '2030' },
      revisions: { '1.25': 1 },
    },
  }
  // Export parses the schema and canonicalizes object keys used by review fingerprints.
  scheme = importSchemeJson(exportSchemeJson(scheme)).scheme
  scheme = setMark(scheme, reviewScheme(scheme), 'signs', true)
  const open = async () => {
    await page.getByRole('button', { name: 'Мои проекты', exact: true }).first().click()
    await page
      .getByRole('group', { name: 'Способ открытия проекта' })
      .getByRole('button', { name: 'Открыть файл' })
      .click()
    await page.locator('#scheme-file').setInputFiles({
      name: 'pin-notice.json',
      mimeType: 'application/json',
      buffer: Buffer.from(exportSchemeJson(scheme)),
    })
    await expect(page.getByText('pin-notice.json', { exact: true })).toBeVisible()
  }
  await page.goto('/')
  await open()
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(page.locator('[data-check="signs"]').getByRole('checkbox')).toBeChecked()
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await page.getByLabel('Коды знаков через запятую').fill('1.25, 3.24_40')
  await page.keyboard.press('Tab')
  const notice = page.getByRole('status').filter({ hasText: 'Закрепление версий PNG снято' })
  await expect(notice).toBeVisible()
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(notice).toBeVisible()
  const check = page.locator('[data-check="signs"]').getByRole('checkbox')
  await expect(check).toBeDisabled()
  await page.getByText('Действия с проектом', { exact: true }).click()
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  await expect(notice).toHaveCount(0)
  await expect(check).toBeChecked()
  await page.getByRole('button', { name: 'Повторить действие', exact: true }).click()
  await expect(notice).toBeVisible()
  await expect(check).toBeDisabled()
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await page.getByRole('button', { name: 'Закрепить версии PNG', exact: true }).click()
  await expect(notice).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Закреплены версии' })).toBeVisible()
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(check).toBeEnabled()
  await expect(check).not.toBeChecked()
  await open()
  await expect(page.getByRole('status').filter({ hasText: /Закреплен[ыие]/ })).toHaveCount(0)
})

test('pinned PNG proportions follow each project and ignore an older delayed response', async ({
  page,
}) => {
  page.on('dialog', (dialog) => dialog.accept())
  let activeRevision = 2
  await page.route('**/api/signs', (route) =>
    route.fulfill({ json: [{ code: '1.25', width: 10, height: 10, revision: activeRevision }] }),
  )
  await page.route('**/api/signs/catalog', (route) =>
    route.fulfill({ json: { id: 2, documentCode: 'УЧЕБНЫЙ', edition: '2026' } }),
  )
  await page.route('**/api/signs/1.25/metadata?rev=1', (route) =>
    route.fulfill({ json: { code: '1.25', revision: 1, width: 16, height: 8 } }),
  )
  await page.route('**/api/signs/1.25/metadata?rev=2', (route) =>
    route.fulfill({ json: { code: '1.25', revision: 2, width: 8, height: 16 } }),
  )
  await page.route('**/api/signs/1.25/metadata?rev=99', (route) =>
    route.fulfill({ status: 404, json: { error: 'Нет версии' } }),
  )
  const releaseOld: Array<() => void> = []
  await page.route('**/api/signs/1.25/metadata?rev=3', async (route) => {
    await new Promise<void>((resolve) => {
      releaseOld.push(resolve)
    })
    await route.fulfill({ json: { code: '1.25', revision: 3, width: 200, height: 1 } })
  })
  await page.route('**/api/signs/1.25/image?*', (route) => {
    const revision = Number(new URL(route.request().url()).searchParams.get('rev'))
    const image = new PNG({ width: revision === 1 ? 16 : 8, height: revision === 1 ? 8 : 16 })
    image.data.fill(200)
    return route.fulfill({ contentType: 'image/png', body: PNG.sync.write(image) })
  })
  const base = importSchemeJson(
    readFileSync('tests/fixtures/legacy-b34-manual.json', 'utf8'),
  ).scheme
  const post = base.placements.find((item) => item.kind === 'sign-post')!
  const open = async (revision: number) => {
    const scheme = {
      ...base,
      id: randomUUID(),
      placements: [
        { ...post, signIds: ['1.25'], position: { anchor: 'abs', offsetXSvg: 300, offsetYSvg: 0 } },
      ],
      signImages: {
        catalog: { documentCode: 'УЧЕБНЫЙ', edition: '2024', id: 1 },
        revisions: { '1.25': revision },
      },
    }
    await page.getByRole('button', { name: 'Мои проекты', exact: true }).first().click()
    await page
      .getByRole('group', { name: 'Способ открытия проекта' })
      .getByRole('button', { name: 'Открыть файл' })
      .click()
    await page.locator('#scheme-file').setInputFiles({
      name: `history-${revision}.json`,
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(scheme)),
    })
    await expect(page.getByText(`history-${revision}.json`, { exact: true })).toBeVisible()
    await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  }
  await page.goto('/')
  await open(1)
  const host = page.locator('.print-host:not(.thumbnail)')
  const ratio = () =>
    host
      .locator('image[data-sign-code="1.25"]')
      .first()
      .evaluate(
        (image) => Number(image.getAttribute('width')) / Number(image.getAttribute('height')),
      )
  await expect.poll(ratio).toBeCloseTo(2)
  await host.evaluate((element) => {
    ;(element as HTMLElement).dataset.continuity = 'same-component'
  })
  const repin = async (revision: number) => {
    activeRevision = revision
    await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
    await page.getByRole('button', { name: 'Закрепить версии PNG' }).click()
    await expect(page.getByText('Закреплены версии 1 кодов PNG. Сохраните проект.')).toBeVisible()
    await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  }
  await repin(2)
  await expect(host).toHaveAttribute('data-continuity', 'same-component')
  await expect.poll(ratio).toBeCloseTo(0.5)
  await open(2)
  await expect.poll(ratio).toBeCloseTo(0.5)
  await repin(3)
  await expect.poll(() => releaseOld.length).toBeGreaterThan(0)
  await repin(2)
  await expect.poll(ratio).toBeCloseTo(0.5)
  const oldResponse = page.waitForResponse('**/api/signs/1.25/metadata?rev=3')
  releaseOld.splice(0).forEach((resolve) => resolve())
  await oldResponse
  await expect.poll(ratio).toBeCloseTo(0.5)
  await open(99)
  await expect(host.locator('[data-missing-sign="1.25"]')).toBeVisible()
  const downloads: string[] = []
  page.on('download', (download) => downloads.push(download.suggestedFilename()))
  await host.getByRole('button', { name: 'Скачать PNG' }).click()
  await expect(host.getByRole('alert')).toContainText('нет PNG: 1.25')
  expect(downloads).toEqual([])
})

test('attaches standards, switches the sign catalog to a new edition and flags the old one', async ({
  page,
}) => {
  const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}`)
  await page.goto('/')
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await page.getByRole('button', { name: 'Нормативные документы' }).click()
  const library = page.locator('.library')
  const addEdition = async (filename: string, text: string, effective: string, kind = 'signs') => {
    await library
      .locator('input[type="file"]')
      .setInputFiles({ name: filename, mimeType: 'application/pdf', buffer: pdf(text) })
    await library.getByRole('button', { name: 'Использовать сведения из имени файла' }).click()
    await library.getByLabel('Назначение').selectOption(kind)
    await library.getByLabel('Дата введения в действие').fill(effective)
    await library.getByRole('button', { name: 'Проверить документ' }).click()
  }
  await addEdition('GOST-R-99289-2024.pdf', 'rules only', '2024-01-01', 'rules')
  await library.getByRole('button', { name: /Добавить в библиотеку/ }).click()
  await expect(library).toContainText('ГОСТ Р 99289-2024 добавлен в библиотеку')
  await addEdition('GOST-R-99290-2024.pdf', 'edition 2024', '2024-06-01')
  await expect(library.getByLabel('Обозначение', { exact: true })).toHaveValue('ГОСТ Р 99290')
  await expect(library.getByLabel('Версия', { exact: true })).toHaveValue('2024')
  await expect(library).toContainText('Станет действующей версией этого документа.')
  await library.getByRole('button', { name: /Добавить в библиотеку/ }).click()
  await expect(library).toContainText('ГОСТ Р 99290-2024 добавлен в библиотеку')
  await expect(
    library.locator('.status-current').filter({ hasText: 'Изображения знаков' }),
  ).toContainText('Версия 2024')

  // Каталог знаков по версии 2024 из библиотеки.
  await page.getByRole('button', { name: 'Импорт Excel и знаков' }).click()
  await page.getByText('Загрузка знаков из ZIP (прежний способ)').click()
  const source = page.getByLabel('Документ из библиотеки')
  await expect(source.locator('option', { hasText: 'ГОСТ Р 99289-2024' })).toHaveCount(0)
  const option = await source
    .locator('option', { hasText: 'ГОСТ Р 99290-2024' })
    .getAttribute('value')
  await source.selectOption(option!)
  const image = new PNG({ width: 8, height: 8 })
  image.data.fill(120)
  const png = PNG.sync.write(image)
  await page.locator('input[type="file"][accept=".zip"]').setInputFiles({
    name: 'signs.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'PNG с номером/1.25.png': png, 'PNG без номера/1.25.png': png })),
  })
  await page.getByRole('button', { name: 'Просмотреть изменения знаков' }).click()
  // На пустой базе 1.25 — новый знак, после других сценариев — изменённое изображение.
  await expect(page.getByText(/Новые знаки|Изменённые изображения/).first()).toBeVisible()
  await page.getByRole('button', { name: 'Подтвердить каталог и создать резервную копию' }).click()
  await expect(page.getByText(/Текущий набор: ГОСТ Р 99290, версия 2024/)).toBeVisible()

  // Новая версия уже введена: прежняя заменена, каталог знаков устарел.
  await page.getByRole('button', { name: 'Нормативные документы' }).click()
  await addEdition('GOST-R-99290-2026.pdf', 'edition 2026', '2026-01-01')
  await expect(library).toContainText('Станет действующей версией вместо ГОСТ Р 99290-2024')
  await library.getByRole('button', { name: /Добавить в библиотеку/ }).click()
  await expect(library.locator('.status-superseded')).toContainText('заменён версией 2026')
  await expect(library.locator('.warning').first()).toContainText(
    'Каталог знаков загружен по версии 2024, а действует ГОСТ Р 99290-2026',
  )
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    library
      .locator('.status-current')
      .filter({ hasText: 'Изображения знаков' })
      .getByRole('link', { name: 'Открыть PDF' })
      .click(),
  ])
  await popup.close()
})

test('a late ZIP preview is discarded when its library source is removed', async ({
  page,
  request,
}) => {
  const headers = { Origin: origin }
  const upload = {
    file: { name: 'training.pdf', data: textPdf([['Учебный источник ZIP']]).toString('base64') },
    meta: {
      code: 'ГОСТ Р 99993',
      edition: '2025',
      title: 'Учебный источник ZIP',
      kind: 'signs',
      effectiveFrom: '2025-01-01',
      amendsId: null,
      note: '',
      actualCheckedAt: '',
    },
  }
  const checked = await request.post(`${api}/api/documents/preview`, { headers, data: upload })
  expect(checked.ok()).toBe(true)
  const added = await request.post(`${api}/api/documents/apply`, {
    headers,
    data: { ...upload, expectedFingerprint: (await checked.json()).fingerprint },
  })
  expect(added.ok()).toBe(true)
  const id = (await added.json()).document.id
  await page.goto('/')
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await page.getByRole('button', { name: 'Импорт Excel и знаков' }).click()
  const archive = page.locator('.zip-import')
  await archive.locator('summary').first().click()
  const source = archive.getByLabel('Документ из библиотеки')
  await source.selectOption(String(id))
  const image = new PNG({ width: 8, height: 8 })
  image.data.fill(140)
  const png = PNG.sync.write(image)
  await archive.locator('input[accept=".zip"]').setInputFiles({
    name: 'training.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'PNG с номером/1.25.png': png, 'PNG без номера/1.25.png': png })),
  })
  let release!: () => void
  let started!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const ready = new Promise<void>((resolve) => {
    started = resolve
  })
  await page.route(
    '**/api/signs/import/preview',
    async (route) => {
      const response = await route.fetch()
      started()
      await gate
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const check = archive.getByRole('button', { name: 'Просмотреть изменения знаков' })
  const delayedPreview = page.waitForResponse((response) =>
    response.url().endsWith('/api/signs/import/preview'),
  )
  await check.click()
  try {
    await ready
    expect((await request.delete(`${api}/api/documents/${id}`, { headers })).ok()).toBe(true)
    await page.getByRole('button', { name: 'Обновить каталоги' }).click()
    await expect(source).toHaveValue('')
  } finally {
    release()
  }
  expect((await delayedPreview).ok()).toBe(true)
  await expect(check).toBeEnabled()
  await expect(archive.locator('.import-plan')).toHaveCount(0)
  await check.click()
  await expect(archive.locator('.import-plan')).toContainText('ГОСТ Р 52290')
})

test('extracts the sign catalog from the PDF of a standard in the library', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await page.getByRole('button', { name: 'Нормативные документы' }).click()
  const library = page.locator('.library')
  await library.locator('input[type="file"]').setInputFiles({
    name: 'GOST-R-99291-2025.pdf',
    mimeType: 'application/pdf',
    buffer: fictionalSignStandard(),
  })
  await library.getByRole('button', { name: 'Использовать сведения из имени файла' }).click()
  await library.getByLabel(/^Назначение/).selectOption('signs')
  await library.getByLabel('Дата введения в действие').fill('2025-01-01')
  await library.getByRole('button', { name: 'Проверить документ' }).click()
  // Keep the post-save lists in flight until the library has been unmounted.
  let releaseLists!: () => void
  const listsMayLoad = new Promise<void>((resolve) => {
    releaseLists = resolve
  })
  await page.route('**/api/documents', async (route) => {
    await listsMayLoad
    await route.continue()
  })
  try {
    await library.getByRole('button', { name: /Добавить в библиотеку/ }).click()
    await expect(library).toContainText('ГОСТ Р 99291-2025 добавлен в библиотеку')
    await page.getByRole('button', { name: 'Импорт Excel и знаков' }).click()
    await expect(library).toHaveCount(0)
  } finally {
    releaseLists()
  }
  const box = page.locator('.pdf-signs')
  const source = box.locator('select')
  const option = await source
    .locator('option', { hasText: 'ГОСТ Р 99291-2025' })
    .getAttribute('value')
  await source.selectOption(option!)
  await box.getByRole('button', { name: 'Извлечь знаки из ГОСТ' }).click()
  await expect(box).toContainText('Страницы 2–3: изображений 7')
  await expect(box).toContainText('У 1 изображений номер не найден')
  await expect(box).toContainText('п. 3.2: «Знаки 1.8, 1.15 - 1.16 допускается')
  await expect(box.locator('[data-key="2-3.2"]')).toContainText('1.34.1_v2')
  const missing = box.locator('[data-key="2-5"]')
  await missing.getByLabel('Номер').fill('1.33')
  await missing.getByLabel('Номер').blur()
  await expect(box).toContainText('Номера изменены')
  await expect(box.getByRole('button', { name: /Записать каталог/ })).toBeDisabled()
  await box.getByRole('button', { name: 'Проверить снова' }).click()
  await expect(missing).toContainText('1.33')
  await box.getByRole('button', { name: /Записать каталог/ }).click()
  await expect(box).toContainText('Каталог знаков записан по ГОСТ Р 99291-2025')
  await expect(page.getByText(/Текущий набор: ГОСТ Р 99291, версия 2025, 10 знаков/)).toBeVisible()
  await page.locator('#sign-search').fill('1.16_ж')
  await expect(page.locator('.gallery figcaption')).toHaveText(['1.16_ж'])
})

test('confirms a normative parameter from the text of an attached document', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await page.getByRole('button', { name: 'Нормативные документы' }).click()
  const library = page.locator('.library')
  await library.locator('input[type="file"]').setInputFiles({
    name: 'odm-218.6.019-2026.pdf',
    mimeType: 'application/pdf',
    buffer: fictionalMethodology(520),
  })
  await library.getByRole('button', { name: 'Использовать сведения из имени файла' }).click()
  await expect(library.getByLabel('Обозначение', { exact: true })).toHaveValue('ОДМ 218.6.019')
  await library.getByLabel('Дата введения в действие').fill('2026-01-01')
  await library.getByRole('button', { name: 'Проверить документ' }).click()
  await library.getByRole('button', { name: /Добавить в библиотеку/ }).click()
  await expect(library).toContainText('добавлен в библиотеку')

  await page.getByRole('button', { name: 'Нормативные параметры' }).click()
  const box = page.locator('.parameters')
  const item = box.locator('[data-parameter="odm-signs-hourly"]')
  await expect(item).toContainText('ОДМ 218.6.019-2026, п. 6.4.4')
  await expect(item).toContainText('используется значение прототипа')
  await item.getByRole('button', { name: 'Проверить и подтвердить' }).click()
  await expect(item.locator('.quote')).toContainText('протяженностью менее 45 м')
  await expect(item).toContainText('Значение из текста: 260 авт/ч.')
  await expect(item.getByLabel('Значение, авт/ч')).toHaveValue('260')
  await expect(item.getByRole('button', { name: 'Подтвердить значение' })).toBeDisabled()
  await box.getByLabel('Кто подтверждает (для журнала)').fill('Учебный составитель')
  await item.getByRole('button', { name: 'Подтвердить значение' }).click()
  await expect(box).toContainText('подтверждено значение 260 авт/ч')
  await expect(item).toContainText('Подтверждено')
  await expect(item.locator('.value')).toHaveText('260 авт/ч')
  await expect(box).toContainText(`Подтверждено 1 из ${parameterDefinitions.length}`)
})

test('opens help for the current screen, searches it and jumps by contents', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await page.getByRole('button', { name: 'Нормативные параметры' }).click()
  await page.getByRole('button', { name: 'Справка', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Справка', level: 1 })).toBeVisible()
  const parameters = page.locator('[data-help="parameters"]')
  await expect(parameters).toHaveClass(/current/)
  await expect(parameters.locator('.ui', { hasText: 'Подтвердить значение' })).toBeVisible()

  const help = page.locator('.help')
  await help.getByLabel('Поиск по справке').fill('сверки 30 января')
  await expect(help.getByRole('status')).toContainText('Найдено разделов')
  await expect(help.locator('[data-help="pu66"]')).toBeVisible()
  await expect(help.locator('[data-help="signs"]')).toHaveCount(0)
  await help
    .getByRole('navigation', { name: 'Оглавление справки' })
    .getByRole('button', { name: 'Этап 4. Проверка и лист A4' })
    .click()
  await expect(help.getByLabel('Поиск по справке')).toHaveValue('')
  await expect(help.locator('[data-help="stage-review"]')).toHaveClass(/current/)
  expect(errors).toEqual([])
})

test('downloads a diagnostics file without card data', async ({ page, request }) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '24 км 7 пк', '90002:24:7')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: 'Реестры', exact: true }).click()
  await page.getByRole('button', { name: 'Диагностика' }).click()
  const panel = page.locator('.diagnostics')
  await expect(panel).toContainText('карточек ПУ-66')
  const download = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'Скачать диагностику' }).click()
  const file = await download
  const report = JSON.parse(readFileSync((await file.path())!, 'utf8'))
  expect(report.kind).toBe('editor-of-tod-diagnostics')
  expect(report.interface.project).toMatchObject({ open: true, template: 'Б.34' })
  expect(report.browser.userAgent).toBeTruthy()
  const text = JSON.stringify(report)
  for (const secret of ['90002', 'Учебная дорога', 'Условная станция']) {
    expect(text).not.toContain(secret)
  }
})

test('A4 print layout and Chromium single-page PDF', async ({ page, request, browserName }) => {
  await page.addInitScript(() => {
    if (location.protocol !== 'about:') localStorage.setItem('tod.text-size', '125')
  })
  await importSampleSignCatalog(request)
  const scheme = createUnlinkedScheme({
    referenceId: 'TEST-PRINT',
    locationText: 'Учебная дорога',
    directionLeft: 'А',
    directionRight: 'Б',
    frontMetres: '18',
    taperMetres: '10',
    bufferMetres: '10',
    location: 'out',
    approachSpeedKmh: '90',
    speedStagesKmh: ['70', '50', '40'],
    yellowTemporarySigns: false,
  })
  scheme.placements = [
    {
      kind: 'sign-post',
      id: 1,
      generatedByTemplate: false,
      position: { anchor: 'abs', offsetXSvg: 300, offsetYSvg: 0 },
      side: 'up',
      stand: 'right',
      signIds: ['1.25'],
      distanceLabel: null,
      distance: null,
    },
  ]
  scheme.nextPlacementId = 2
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл' }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: `printable-${scheme.id}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(exportSchemeJson(scheme)),
  })
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(page.locator('.print-host .preview-scroll')).not.toHaveClass(/blocked/)
  await expect(page.locator('html')).toHaveCSS('font-size', '20px')
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('html')).toHaveCSS('font-size', '16px')
  await expect(page.locator('.print-host')).toHaveCSS('margin-top', '0px')
  await expect(page.locator('.print-host')).toBeVisible()
  await expect(page.locator('.print-host svg')).toBeVisible()
  // Playwright exposes PDF generation only for Chromium. All print-media checks above
  // run in Firefox as well; the existing one-page assertion remains on Chromium.
  if (browserName === 'chromium') {
    const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true })
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).toHaveLength(1)
  }
})

test('distances and speeds follow normative values but stay editable; saved projects are easy to find', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '36 км 1 пк', '90003:36:1')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByText('Дополнительно', { exact: true }).click()

  const d300 = page.locator('[data-field="parameters.signDistancesMetres.d300"]')
  const approach = page.locator('[data-field="parameters.approachSpeedKmh"]')
  await expect(d300).toHaveValue('300')
  await expect(page.locator('[data-field="parameters.speedStagesKmh.0"]')).toHaveValue('70')
  const d300Label = page.locator('label', { has: d300 })
  await expect(d300Label).toContainText('по нормативу')

  // Правка под местные условия остаётся и помечается.
  await d300.fill('280')
  await expect(d300Label).toContainText('Изменено · норматив 300')

  // Смена местоположения подставляет значения населённого пункта, правка вне его сохраняется.
  await page.locator('[data-field="parameters.location"]').selectOption('in')
  await expect(approach).toHaveValue('60')
  await expect(page.locator('[data-field="parameters.signDistancesMetres.n100"]')).toHaveValue(
    '100',
  )
  await expect(d300).toHaveCount(0)
  await page.locator('[data-field="parameters.location"]').selectOption('out')
  await expect(approach).toHaveValue('90')
  await expect(d300).toHaveValue('280')
  await d300Label.getByRole('button', { name: 'Вернуть' }).click()
  await expect(d300).toHaveValue('300')

  // Своя разрешённая скорость пересчитывает ступени: 70 → 50 → 40 на 50 → 40 → 40.
  await approach.fill('70')
  await approach.blur()
  await expect(page.locator('[data-field="parameters.speedStagesKmh.0"]')).toHaveValue('50')
  await expect(page.locator('label', { has: approach })).toContainText('Изменено · норматив 90')
  await page.getByRole('button', { name: 'Вернуть все нормативные значения' }).click()
  await expect(approach).toHaveValue('90')
  await expect(page.locator('[data-field="parameters.speedStagesKmh.0"]')).toHaveValue('70')

  // Отличие от норматива попадает в «Проверить вручную», «Перейти» ведёт к полю на этапе 2.
  await d300.fill('280')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await page
    .locator('li', { hasText: 'Расстояния и скорости не по нормативным значениям' })
    .getByRole('link', { name: 'Перейти' })
    .click()
  await expect(d300).toBeFocused()
  await d300Label.getByRole('button', { name: 'Вернуть' }).click()
  await page.getByRole('button', { name: 'Сохранить проект' }).click()
  await expect(page.locator('.save-state')).toHaveText('Сохранён')

  // «Мои проекты»: проект узнаётся по переезду и находится поиском.
  await page.getByRole('button', { name: 'Мои проекты' }).first().click()
  const list = page.locator('#local-projects-title ~ .project-list')
  const card = list.locator('li', { hasText: 'Переезд 90003:36:1' })
  await expect(card).toContainText('открыт сейчас')
  await page.getByLabel('Найти проект').fill('90003')
  await expect(list.locator('> li')).toHaveCount(1)
  await page.getByLabel('Найти проект').fill('нет такого переезда')
  await expect(page.getByText('Ничего не найдено')).toBeVisible()
})

test('template plate 8.2.1 shows the dangerous section length and the sign size follows table 1', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  // Двухполосная дорога вне населённого пункта: типоразмер II по таблице 1 ГОСТ Р 52289.
  const size = page.locator('[data-field="parameters.signSize"]')
  await expect(size).toHaveValue('II')
  await expect(page.locator('label', { has: size })).toContainText('по нормативу')
  await size.selectOption('III')
  await expect(page.locator('label', { has: size })).toContainText('Изменено · норматив II')
  await page.getByLabel('Регулирование Б.34').selectOption('two')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('300')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  await expect(page.locator('li', { hasText: 'Типоразмер знаков не по таблице 1' })).toBeVisible()

  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await page.getByRole('button', { name: 'Собрать черновой шаблон' }).click()
  // Отвод 10 + буфер 10 + фронт 18 = 38 м от начала отвода до конца работ.
  const plates = page.locator('.print-host [data-drawn-sign="8.2.1_38"]')
  await expect(plates).toHaveCount(2)
  await expect(plates.first()).toContainText('38 м')
})

test('help shows the author, the MIT license and third-party components', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Справка', exact: true }).first().click()
  await page
    .getByRole('navigation', { name: 'Оглавление справки' })
    .getByRole('button', { name: 'О программе и лицензии' })
    .click()
  const about = page.locator('[data-help="about"]')
  await expect(about).toContainText('Манченко Иван Григорьевич')
  await about.getByText('Текст лицензии (оригинал, имеет юридическую силу)').click()
  await expect(about.locator('pre[lang="en"]')).toContainText('Permission is hereby granted')
  // В сборке (exe) — список компонентов; в режиме разработки он не формируется.
  await expect(
    about.getByText(/Открыть полные тексты лицензий|Список формируется при сборке/),
  ).toBeVisible()
  if (process.env.TOD_E2E_EXE) {
    await about.getByText(/Локальный сервер —/).click()
    await expect(about.getByRole('cell', { name: 'pdfjs-dist' })).toBeVisible()
  }
})

test('revision save locks input, restore creates history and a conflict preserves undo', async ({
  page,
  request,
}) => {
  const scheme = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
  scheme.parameters.location = 'out'
  const id = scheme.id
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: `revisions-${id}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(scheme)),
  })
  await page.getByRole('button', { name: 'Сохранить проект', exact: true }).click()
  await expect(page.locator('.save-state')).toHaveText('Сохранён')
  await page.getByRole('button', { name: 'Сохранить проект', exact: true }).click()
  await expect(page.locator('.feedback.notice')).toContainText('версия 1')
  await expect(page.locator('.feedback.error')).toHaveCount(0)
  expect((await (await request.get(`${api}/api/projects/${id}`)).json()).revision).toBe(1)
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByText('Дополнительно', { exact: true }).click()
  const field = page.locator('[data-field="parameters.signDistancesMetres.d300"]')
  await field.fill('280')
  await page.keyboard.press('Tab')

  let release!: () => void
  const delivery = new Promise<void>((resolve) => {
    release = resolve
  })
  let written = false
  await page.route(`**/api/projects/${id}`, async (route) => {
    if (route.request().method() !== 'PUT') return route.continue()
    const response = await route.fetch()
    written = true
    await delivery
    await route.fulfill({ response })
  })
  await page.getByRole('button', { name: 'Сохранить проект', exact: true }).click()
  await expect.poll(() => written).toBe(true)
  await expect(field).toBeDisabled()
  release()
  await expect(page.locator('.save-state')).toHaveText('Сохранён')
  await page.unroute(`**/api/projects/${id}`)
  await expect(field).toHaveValue('280')
  await page.getByText('Действия с проектом', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Отменить действие', exact: true })).toBeEnabled()

  await page.getByRole('button', { name: 'Мои проекты', exact: true }).first().click()
  const activeCard = page
    .locator('#local-projects-title ~ .project-list > li')
    .filter({ hasText: 'открыт сейчас' })
  await expect(activeCard).toHaveCount(1)
  await activeCard.getByRole('button', { name: 'Версии', exact: true }).click()
  page.once('dialog', (dialog) => dialog.accept())
  await activeCard.getByRole('button', { name: 'Вернуться к этой версии', exact: true }).click()
  await expect(page.locator('.feedback.notice')).toContainText('сохранён как версия 3')
  const restored = await (await request.get(`${api}/api/projects/${id}`)).json()
  expect(restored.revision).toBe(3)
  expect(restored.scheme.parameters.signDistancesMetres.d300).toBe(
    scheme.parameters.signDistancesMetres.d300,
  )
  const revisions = await (await request.get(`${api}/api/projects/${id}/revisions`)).json()
  expect(revisions.map((item: { revision: number }) => item.revision)).toEqual([3, 2, 1])

  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await expect(field).toHaveValue(String(scheme.parameters.signDistancesMetres.d300))
  await expect(page.getByRole('button', { name: 'Отменить действие', exact: true })).toBeDisabled()
  await field.fill('270')
  await page.keyboard.press('Tab')
  // Another local client advances the database while this editor keeps revision 3.
  const concurrent = await request.put(`${api}/api/projects/${id}`, {
    headers: { Origin: origin },
    data: {
      scheme: {
        ...restored.scheme,
        parameters: { ...restored.scheme.parameters, locationText: 'Правка другого окна' },
      },
      expectedRevision: 3,
    },
  })
  expect(concurrent.ok()).toBe(true)
  expect((await concurrent.json()).revision).toBe(4)
  await page.getByRole('button', { name: 'Сохранить проект', exact: true }).click()
  await expect(page.locator('.feedback.error')).toContainText('Ваши правки остались открытыми')
  await expect(field).toHaveValue('270')
  await expect(page.getByRole('button', { name: 'Отменить действие', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  await expect(field).toHaveValue(String(scheme.parameters.signDistancesMetres.d300))
  await expect(page.getByRole('button', { name: 'Повторить действие', exact: true })).toBeEnabled()
  expect((await (await request.get(`${api}/api/projects/${id}`)).json()).revision).toBe(4)
})

test('editor shell keeps one recovery session, form input and history across screens', async ({
  page,
  request,
}) => {
  const scheme = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
  scheme.parameters.location = 'out'
  const filename = `shell-details-${scheme.id}.json`
  let ownerId = ''
  page.on('request', (call) => {
    if (call.method() === 'PUT' && call.url().includes('/api/recovery/')) {
      const body = call.postDataJSON()
      if (body.fileName === filename) ownerId = body.ownerId
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: filename,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(scheme)),
  })
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByText('Дополнительно', { exact: true }).click()
  const d300 = page.locator('[data-field="parameters.signDistancesMetres.d300"]')
  await d300.fill('280')
  await expect(page.locator('.save-state')).toContainText(
    'Неприменённый ввод · копия восстановления записана',
  )
  const copies = (await (await request.get(`${api}/api/recovery`)).json()).filter(
    (copy: { fileName: string }) => copy.fileName === filename,
  )
  expect(copies).toHaveLength(1)
  const sessionId = copies[0].sessionId
  for (const name of [
    /Исходные данные.*Переезд и ПУ-66/,
    /Знаки и объекты.*Поле и свойства/,
    /^Проекты$/,
    /^Справка$/,
    /^Реестры$/,
  ]) {
    await page.getByRole('button', { name }).first().click()
  }
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await expect(d300).toHaveValue('280')
  const d250 = page.locator('[data-field="parameters.signDistancesMetres.d250"]')
  await d250.fill('260')
  await page.getByRole('button', { name: 'Справка', exact: true }).first().click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await expect(d250).toHaveValue('260')
  await page.getByText('Действия с проектом', { exact: true }).click()
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  await expect(d300).toHaveValue('280')
  await expect(d250).toHaveValue(String(scheme.parameters.signDistancesMetres.d250))
  await page.getByRole('button', { name: 'Повторить действие', exact: true }).click()
  await expect(d250).toHaveValue('260')
  await expect(page.locator('.save-state')).toContainText('Копия восстановления записана')
  const after = (await (await request.get(`${api}/api/recovery`)).json()).filter(
    (copy: { fileName: string }) => copy.fileName === filename,
  )
  expect(after.map((copy: { sessionId: string }) => copy.sessionId)).toEqual([sessionId])
  const snapshot = await (
    await request.get(`${api}/api/recovery/${sessionId}?ownerId=${ownerId}`)
  ).json()
  expect(snapshot.scheme.id).toBe(scheme.id)
  expect(snapshot.scheme.parameters.signDistancesMetres).toMatchObject({ d300: 280, d250: 260 })
})

test('an invalid buffer survives an independent edit; correcting a number creates one undo step', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  const geometry = page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ })
  await geometry.click()
  const buffer = page.locator('[data-field="parameters.workZones.b34.bufferMetres"]')
  const previous = await buffer.inputValue()
  await buffer.fill('-5')
  await buffer.press('Tab')
  await expect(buffer).toHaveAttribute('aria-invalid', 'true')
  await expect(buffer.locator('..').getByRole('alert')).toContainText('буфер')
  const traffic = page.getByLabel('Интенсивность, авт./ч (по данным составителя)')
  await traffic.fill('277')
  await traffic.press('Enter')
  await expect(buffer).toHaveValue('-5')
  await expect(page.getByRole('button', { name: 'Сохранить проект', exact: true })).toBeDisabled()
  await buffer.fill('')
  await buffer.pressSequentially('18,5')
  await buffer.press('Enter')
  await expect(buffer).not.toHaveAttribute('aria-invalid', 'true')
  await page.keyboard.press('Control+z')
  await expect(buffer).toHaveValue(previous)
  await expect(traffic).toHaveValue('277')
  await page.keyboard.press('Control+y')
  await expect(buffer).toHaveValue('18.5')
  await page.getByText('Дополнительно', { exact: true }).click()
  const yellow = page.getByLabel('Жёлтый фон временных знаков')
  const wasYellow = await yellow.isChecked()
  await yellow.setChecked(!wasYellow)
  await yellow.press('Control+z')
  await expect(yellow).toBeChecked({ checked: wasYellow })
  await traffic.fill('278')
  await page.getByRole('button', { name: 'Сохранить проект', exact: true }).click()
  await expect(page.locator('.save-state')).toHaveText('Сохранён')
})

test('editor shell keeps a selected object and its completed text edit across screens', async ({
  page,
  request,
}) => {
  const scheme = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
  const filename = `shell-object-${scheme.id}.json`
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: filename,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(scheme)),
  })
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  const selected = page
    .getByRole('navigation', { name: 'Объекты открытого проекта' })
    .getByRole('button', { name: /^№ 2/ })
  await selected.click()
  const text = page.getByLabel('Текст надписи', { exact: true })
  await text.fill('Исправленная надпись')
  await expect(page.locator('.save-state')).toContainText(
    'Неприменённый ввод · копия восстановления записана',
  )
  for (const name of [/Схема движения.*Размеры и вариант/, /^Проекты$/, /^Реестры$/, /^Справка$/]) {
    await page.getByRole('button', { name }).first().click()
  }
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await expect(selected).toHaveAttribute('aria-pressed', 'true')
  await expect(text).toHaveValue('Исправленная надпись')
  await expect(page.getByRole('button', { name: 'Сохранить проект', exact: true })).toBeEnabled()
  await page.getByText('Действия с проектом', { exact: true }).click()
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  await expect(text).toHaveValue('Ручная правка')
  await page.getByRole('button', { name: 'Повторить действие', exact: true }).click()
  await expect(text).toHaveValue('Исправленная надпись')
  await expect(page.locator('.save-state')).toContainText('Копия восстановления записана')
  const copies = (await (await request.get(`${api}/api/recovery`)).json()).filter(
    (copy: { fileName: string }) => copy.fileName === filename,
  )
  expect(copies).toHaveLength(1)
  await text.fill('')
  await text.press('Tab')
  await expect(text).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('.save-state')).toContainText(
    'Неприменённый ввод · копия восстановления записана',
  )
  await page.reload()
  await page
    .locator('li', { hasText: filename })
    .getByRole('button', { name: 'Восстановить', exact: true })
    .click()
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await expect(text).toHaveValue('')
  await expect(text).toHaveAttribute('aria-invalid', 'true')
  await text.fill('Исправлено после восстановления')
  await page.getByRole('button', { name: 'Сохранить проект', exact: true }).click()
  await expect(page.locator('.save-state')).toHaveText('Сохранён')
  const saved = await (await request.get(`${api}/api/projects/${scheme.id}`)).json()
  expect(saved.scheme.placements.find((item: { id: number }) => item.id === 2).text).toBe(
    'Исправлено после восстановления',
  )
})

test('post distance in metres drives the place on the sheet, the caption and the stage 2 link', async ({
  page,
  request,
}) => {
  // Каталог знаков нужен форме стойки: без него коды не принимаются.
  await page.route('**/api/signs', (route) =>
    route.fulfill({ json: [{ code: '1.25', width: 8, height: 8, revision: 1 }] }),
  )
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByLabel('Регулирование Б.34').selectOption('two')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('300')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await page.getByRole('button', { name: 'Собрать черновой шаблон' }).click()

  // У стоек рабочей области подписаны расстояния; у начала работ — «0».
  const workspace = page.locator('[aria-labelledby="workspace-title"]')
  const captions = workspace.locator('[data-post-distance]')
  await expect(captions).toHaveCount(10)
  await expect(captions.filter({ hasText: /^\s*150 м\s*$/ })).toHaveCount(2)
  await expect(captions.filter({ hasText: /^\s*0\s*$/ })).toHaveCount(2)

  // Стойка шаблона связана с полем этапа 2; условных координат в форме нет.
  const narrowing = workspace.getByRole('button', { name: /Стойка № 3:/ })
  await narrowing.click()
  const mode = page.locator('[data-field="placement.distanceMode"]')
  await expect(mode).toHaveValue('d150')
  await expect(page.locator('[data-field="placement.approach"]')).toHaveValue('left')
  await expect(page.getByLabel('Привязка')).toHaveCount(0)
  const before = await narrowing.boundingBox()

  // Поле этапа 2 меняет подписи связанных стоек обоих подходов; место в ряду прежнее.
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByText('Дополнительно', { exact: true }).click()
  await page.locator('[data-field="parameters.signDistancesMetres.d150"]').fill('180')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await expect(captions.filter({ hasText: /^\s*180 м\s*$/ })).toHaveCount(2)
  expect((await narrowing.boundingBox())!.x).toBeCloseTo(before!.x, 0)

  // Стрелка вправо приближает левую стойку к началу работ на 5 м и даёт ей своё значение.
  await narrowing.focus()
  await page.keyboard.press('ArrowRight')
  await expect(narrowing.locator('[data-post-distance]')).toHaveText(/175 м/)
  await expect(captions.filter({ hasText: /^\s*180 м\s*$/ })).toHaveCount(1)
  await narrowing.click()
  await expect(mode).toHaveValue('own')
  await expect(page.locator('[data-field="placement.distanceMetres"]')).toHaveValue('175')

  // Перенос мышью показывает будущее расстояние и меняет его при отпускании.
  const box = (await narrowing.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - 20, box.y + box.height / 2, { steps: 4 })
  await expect(narrowing.locator('[data-post-distance]')).toHaveText(/≈ \d+ м/)
  await page.mouse.up()
  const moved = await narrowing.locator('[data-post-distance]').innerText()
  expect(Number(/(\d+) м/.exec(moved)![1])).toBeGreaterThan(175)

  // Новая стойка создаётся с расстоянием; без числа не применяется.
  await page.getByRole('button', { name: 'Добавить стойку' }).click()
  await expect(mode).toHaveValue('own')
  await page.getByLabel('Коды знаков через запятую').fill('1.25')
  await page.getByRole('button', { name: 'Создать объект' }).click()
  await expect(
    page.locator('.object-editor [role="alert"], form [role="alert"]').first(),
  ).toContainText('Расстояние до начала работ, м')
  await page.locator('[data-field="placement.distanceMetres"]').fill('400')
  await page.getByRole('button', { name: 'Создать объект' }).click()
  await expect(captions.filter({ hasText: /^\s*400 м\s*$/ })).toHaveCount(1)

  // На листе подписи расстояний те же.
  await page.getByRole('button', { name: /Проверка и лист.*A4 для сверки/ }).click()
  const sheet = page.locator('.print-host')
  await expect(sheet).toContainText('400 м')
  await expect(sheet).toContainText('180 м')
  await expect(sheet).not.toContainText('{d')

  // Справа ступени 250 и 180 м: интервал 70 м вне диапазона п. 5.4.22 — пункт для сверки.
  const interval = page.locator('.checks li', { hasText: 'Интервал между знаками 3.24' })
  await expect(interval).toContainText('подход справа')
  await expect(interval).toContainText('180 м): 70 м')
  await expect(interval).toContainText('ГОСТ Р 58350')
})

test('switching the B.34 mode offers the taper length, applied and undone only by buttons', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  const taper = page.getByLabel('Отвод, м').last()
  const offer = page.locator('.taper-offer')
  await expect(taper).toHaveValue('10')
  await expect(offer).toHaveCount(0)
  // Знаки 2.6/2.7: предлагается 15 м по табл. И.1, введённое значение не меняется само.
  await page.getByLabel('Регулирование Б.34').selectOption('signs')
  await expect(offer).toContainText('Для знаков приоритета 2.6/2.7 отвод — 15 м')
  await expect(offer).toContainText('сейчас 10 м')
  await expect(taper).toHaveValue('10')
  await offer.getByRole('button', { name: 'Подставить отвод 15 м' }).click()
  await expect(taper).toHaveValue('15')
  await expect(offer).toContainText('Отвод заменён: было 10 м.')
  await offer.getByRole('button', { name: 'Вернуть прежний отвод' }).click()
  await expect(taper).toHaveValue('10')
  await offer.getByRole('button', { name: 'Подставить отвод 15 м' }).click()
  await expect(offer.getByRole('button', { name: 'Вернуть прежний отвод' })).toBeVisible()
  // Обратно к регулировщикам: 15 м осталось от знаков — предлагается отвод рисунка Б.34.
  await page.getByLabel('Регулирование Б.34').selectOption('two')
  await expect(offer).toContainText('В поле остался отвод для знаков 2.6/2.7 — 15 м')
  await expect(taper).toHaveValue('15')
  await offer.getByRole('button', { name: 'Подставить отвод 10 м' }).click()
  await expect(taper).toHaveValue('10')
  // Ручная правка после подстановки: «Вернуть» исчезает, своё число при регулировщиках не трогается.
  await taper.fill('12')
  await expect(offer).toHaveCount(0)
})

test('stage 2 edits rebuild a built template in one undoable step and report the changes', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await page.getByLabel('Регулирование Б.34').selectOption('two')
  await page.getByLabel('Интенсивность, авт./ч (по данным составителя)').fill('300')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await page.getByRole('button', { name: 'Собрать черновой шаблон' }).click()
  const meta = page.locator('.project-meta')
  const count = async () => Number(/объектов (\d+)/.exec((await meta.textContent()) ?? '')![1])
  const built = await count()
  expect(built).toBeGreaterThan(10)

  page.once('dialog', async (dialog) => {
    expect(dialog.message()).toContain('Состав и положение объектов остаются прежними.')
    await dialog.dismiss()
  })
  await page.getByRole('button', { name: 'Собрать черновой шаблон' }).click()
  expect(await count()).toBe(built)

  await page.locator('summary').filter({ hasText: 'Слои листа' }).press('Enter')
  const lockSigns = page.getByRole('checkbox', { name: 'Заблокировать слой «Знаки»' })
  await lockSigns.press('Space')
  const geometry = page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ })
  await geometry.press('Enter')
  const location = page.locator('[data-field="parameters.location"]:visible')
  await location.selectOption('in')
  await expect(location).toHaveValue('out')
  await expect(page.locator('[data-test="template-notice"]')).toContainText(
    'заблокированный слой «Знаки»',
  )
  expect(await count()).toBe(built)
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).press('Enter')
  await lockSigns.press('Space')
  await geometry.press('Enter')

  // Отказ сохраняет прежний выбор. Подтверждение меняет параметры и стойки вместе.
  page.once('dialog', async (dialog) => {
    expect(dialog.message()).toContain('скорость в зоне слева')
    await dialog.dismiss()
  })
  await location.selectOption('in')
  await expect(location).toHaveValue('out')
  expect(await count()).toBe(built)
  page.once('dialog', (dialog) => dialog.accept())
  await location.selectOption('in')
  const notice = page.locator('[data-test="template-notice"]')
  await expect(notice).toContainText('Типовые объекты перестроены по новым параметрам')
  await expect(notice).toContainText('скорость в зоне слева')
  await expect(notice).toContainText('Ручные объекты сохранены.')
  const settled = await count()
  expect(settled).toBeLessThan(built)
  // То же сообщение на этапе 3.
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Типовые объекты перестроены' }),
  ).toBeVisible()

  // Одна отмена возвращает и местоположение, и объекты.
  await page.getByText('Действия с проектом', { exact: true }).click()
  await page.getByRole('button', { name: 'Отменить действие', exact: true }).click()
  await expect.poll(count).toBe(built)
  await page.getByRole('button', { name: /Схема движения.*Размеры и вариант/ }).click()
  await expect(location).toHaveValue('out')
  // Сообщение описывало отменённое действие и исчезает вместе с ним.
  await expect(notice).toHaveCount(0)

  // Правка, не влияющая на раскладку, объекты не трогает и сообщения не даёт.
  await page.getByLabel('Видимость встречного автомобиля ограничена').check()
  await expect(notice).toHaveCount(0)
  expect(await count()).toBe(built)
})

test('manages local projects and starts a fresh scheme for a different crossing', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  const tag = 'И9 ' + randomUUID().slice(0, 8)
  const original = importSchemeJson(
    readFileSync('tests/fixtures/legacy-b34-manual.json', 'utf8'),
  ).scheme
  original.id = randomUUID()
  original.crossing.referenceId = '90001:12:3'
  original.parameters.locationText = tag + ' первый'
  original.parameters.workConditions = {
    kind: 'short',
    durationHours: 4,
    daylight: 'day',
    sectionMetres: 48,
    regulatorsPresent: true,
  }
  original.parameters.regulation.hourly = '310'
  original.reviewMarks = {
    synthetic: { markedAt: '2026-10-01T10:00:00.000Z', fingerprint: 'a'.repeat(16) },
  }
  const headers = { Origin: origin }
  const save = async (scheme: typeof original) =>
    expect(
      (
        await request.put(api + '/api/projects/' + scheme.id, {
          headers,
          data: { scheme, expectedRevision: 0 },
        })
      ).ok(),
    ).toBe(true)
  await save(original)
  const second = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
  second.id = randomUUID()
  second.parameters.locationText = tag + ' второй'
  await save(second)
  await page.goto('/')
  await page
    .getByRole('group', { name: 'Способ открытия проекта' })
    .getByRole('button', { name: 'Мои проекты' })
    .click()
  const list = page.locator('.project-list > li')
  await page.getByLabel('Найти проект').fill(tag)
  await expect(list).toHaveCount(2)
  await expect(list.first()).toContainText('второй')
  await page.getByLabel('Сортировка').selectOption('oldest')
  await expect(list.first()).toContainText('первый')
  await page.getByLabel('Сортировка').selectOption('variant')
  await expect(list.first()).toContainText('Б.33')
  await page.getByLabel('Вариант', { exact: true }).selectOption('b34')
  await expect(list).toHaveCount(1)
  await list.getByRole('button', { name: 'Заметка' }).click()
  await page.getByLabel('Заметка к проекту').fill('Работа в дневное окно')
  await page.getByRole('button', { name: 'Сохранить заметку' }).click()
  await expect(list).toContainText('Работа в дневное окно')
  page.once('dialog', (dialog) => dialog.dismiss())
  await list.getByRole('button', { name: 'В архив', exact: true }).click()
  await expect(list).toHaveCount(1)
  page.once('dialog', (dialog) => dialog.accept())
  await list.getByRole('button', { name: 'В архив', exact: true }).click()
  await expect(page.getByText(/Проект перенесён в архив. Резервная копия: registry-/)).toBeVisible()
  await expect(list).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'Архив', exact: true }).click()
  await page.getByLabel('Найти проект').fill(tag)
  await expect(list).toContainText('Работа в дневное окно')
  await list.getByRole('button', { name: 'Вернуть из архива' }).click()
  await expect(list).toHaveCount(0)
  await page.getByRole('button', { name: 'Действующие' }).click()
  await list
    .filter({ hasText: tag + ' первый' })
    .getByRole('button', { name: 'Создать похожий' })
    .click()
  await expect(page.getByRole('heading', { name: 'Создать похожий проект' })).toBeVisible()
  const card = page.getByLabel('Локальная карточка')
  await expect(card).toHaveValue('')
  await expect(card.locator('option[value="90001:12:3"]')).toHaveCount(0)
  await card.selectOption('90002:24:7')
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await expect(page.getByLabel('Фронт работ, м')).toHaveValue('18')
  await expect(page.getByLabel('Участок', { exact: true })).toHaveValue('')
  await page.getByLabel('Вне населённого пункта').check()
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await expect(
    page.locator('[data-field="parameters.workConditions.durationHours"]:visible'),
  ).toHaveValue('4')
  await expect(page.getByLabel('Интенсивность в двух направлениях, авт./ч')).toHaveValue('')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname.startsWith('/api/projects/'),
  )
  await page.getByRole('button', { name: 'Сохранить проект', exact: true }).click()
  const { scheme, revision } = await (await saved).json()
  expect(scheme.id).not.toBe(original.id)
  expect(revision).toBe(1)
  expect(scheme).toMatchObject({
    crossing: {
      referenceId: '90002:24:7',
      source: 'local-pu66',
      snapshot: { revision: expect.any(Number) },
    },
    placements: [],
    source: { kind: 'created-in-editor' },
    signImages: { catalog: null, revisions: {} },
    parameters: {
      workConditions: { durationHours: 4, regulatorsPresent: false, sectionMetres: null },
    },
  })
  expect(scheme.reviewMarks).toEqual({})
  expect(scheme.roadLayout.nodes).toEqual([])
  expect(scheme.titleBlock.developer.name).toBe('')
  const source = await (await request.get(api + '/api/projects/' + original.id)).json()
  expect(source.scheme.reviewMarks).toEqual(original.reviewMarks)
  expect(source.revision).toBe(1)
})

test('block help preserves the wizard step and explains work dimensions and sheet points', async ({
  page,
  request,
}) => {
  await importSampleCards(request)
  await page.goto('/')
  await openNewProjectTab(page)
  await page.getByLabel('Локальная карточка').selectOption('90001:12:3')
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  const front = page.getByLabel('Фронт работ, м', { exact: true })
  await front.fill('18')
  const term = page.locator('.term-hint:visible').filter({ hasText: 'Фронт работ, м' })
  await term.hover()
  await expect(page.getByRole('tooltip')).toContainText('Длина рабочей зоны')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  const link = page.locator('a[href="#help-new-project"]:visible')
  await link.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Новый проект по карточке ПУ-66' })
  await expect(
    dialog.getByRole('heading', { name: 'Новый проект по карточке ПУ-66' }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(link).toBeFocused()
  await expect(front).toHaveValue('18')
  await page.getByLabel('Отвод, м', { exact: true }).fill('10')
  await page.getByLabel('Буфер, м', { exact: true }).fill('10')
  await page.getByLabel('Вне населённого пункта').check()
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  const points = page.locator('.guide .term-hint')
  await expect(points).toHaveCount(6)
  for (const point of await points.all()) {
    await point.focus()
    await expect(page.getByRole('tooltip')).toContainText((await point.innerText()) + ' — ')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
  }
  await page.locator('.sign-palette a[href="#help-stage-objects"]:visible').first().click()
  await page.getByRole('button', { name: 'Закрыть справку' }).click()
  await expect(page.getByRole('heading', { name: 'Рабочая область объектов' })).toBeVisible()
})

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 1092, height: 614 },
]) {
  test(
    'keyboard workplace creates, reviews, saves and reopens at width ' + viewport.width,
    async ({ page, request }) => {
      test.setTimeout(90000)
      // Standard and 125% browser zoom equivalents, both with the largest interface text.
      await page.setViewportSize(viewport)
      await importSampleCards(request)
      await page.goto('/')
      const key = (key: string) => page.keyboard.press(key)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const activate = async (target: ReturnType<typeof button>, backwards = false) => {
        await tabTo(page, target, backwards)
        await key('Enter')
      }
      await activate(button('Оформление'))
      const size = page.getByRole('combobox', { name: 'Размер текста' })
      await tabTo(page, size)
      await key('End')
      await expect(page.locator('html')).toHaveCSS('font-size', '20px')
      await key('Escape')
      await expect(button('Оформление')).toBeFocused()
      await activate(
        page
          .getByRole('group', { name: 'Способ открытия проекта' })
          .getByRole('button', { name: 'Новый проект' }),
      )
      const search = page.getByLabel('Поиск карточки')
      await tabTo(page, search)
      await page.keyboard.insertText('12 км 3 пк')
      const card = page.getByLabel('Локальная карточка')
      await tabTo(page, card)
      await key('ArrowDown')
      await expect(card).toHaveValue('90001:12:3')
      await expectWorkplaceToFit(page)
      const next = button('Далее')
      await activate(next)
      for (const [label, value] of [
        ['Фронт работ, м', '40'],
        ['Отвод, м', '10'],
        ['Буфер, м', '10'],
      ] as const) {
        await tabTo(page, page.getByLabel(label, { exact: true }))
        await page.keyboard.insertText(value)
      }
      await tabTo(page, page.getByLabel('Вне населённого пункта'))
      await key('Space')
      await expectWorkplaceToFit(page)
      await activate(next)
      const field = (name: string) =>
        page.locator('[data-field="parameters.workConditions.' + name + '"]:visible')
      await tabTo(page, field('kind'))
      await key('ArrowDown')
      await tabTo(page, field('durationHours'))
      await page.keyboard.insertText('5')
      await tabTo(page, field('daylight'))
      await key('ArrowDown')
      await tabTo(page, field('regulatorsPresent'))
      await key('Space')
      await expectWorkplaceToFit(page)
      await activate(button('Создать и собрать схему'))
      await expect(page.locator('#project-sheet-preview')).toBeFocused()
      await expectWorkplaceToFit(page)
      const checklist = page.getByRole('navigation', { name: 'Чек-лист выпуска' })
      await activate(checklist.getByRole('button', { name: 'Заполнить реквизиты' }), true)
      const organization = page.locator('[data-field="titleBlock.developer.organization"]')
      await expect(organization).toBeFocused()
      await page.keyboard.insertText('Учебная организация')
      await key('Tab')
      await activate(button('Сохранить проект'), true)
      await expect(page.locator('.save-state')).toContainText('Сохран')
      await page.reload()
      await key('Tab')
      const skip = page.getByRole('link', { name: 'Перейти к рабочей области' })
      await expect(skip).toBeFocused()
      await key('Enter')
      await expect(page.locator('#workspace-content')).toBeFocused()
      await expect(page.locator('html')).toHaveCSS('font-size', '20px')
      const row = page.locator('.project-list > li').filter({ hasText: '90001:12:3' }).first()
      await activate(row.getByRole('button', { name: 'Открыть', exact: true }))
      await expect(organization).toHaveValue('Учебная организация')
      for (const stage of ['source', 'geometry', 'objects', 'review']) {
        const target = page.locator('[data-stage="' + stage + '"]')
        await activate(target, stage === 'source')
        await expect(target).toHaveAttribute('aria-current', 'step')
        await expectWorkplaceToFit(page)
      }
      await activate(button('Реестры'), true)
      const registryTabs = page.getByRole('group', { name: 'Раздел реестров' }).getByRole('button')
      for (const tab of await registryTabs.all()) {
        await activate(tab)
        await expect(tab).toHaveAttribute('aria-pressed', 'true')
        await expectWorkplaceToFit(page)
      }
      await activate(
        page.locator('.top-actions').getByRole('button', { name: 'Справка', exact: true }),
        true,
      )
      await expect(page.locator('[data-help="diagnostics"]')).toHaveClass(/current/)
      await expectWorkplaceToFit(page)
    },
  )
}

test('places taper cones and applies a post composition from the project', async ({
  page,
  request,
}) => {
  await page.route('**/api/signs', (route) =>
    route.fulfill({
      json: ['3.24', '3.24_70', '3.20', '1.20.2', '1.20.3']
        .flatMap((code) => [code, code + '_ж'])
        .map((code) => ({ code, width: 8, height: 8, revision: 1 })),
    }),
  )
  await importSampleCards(request)
  await page.goto('/')
  await fillNewProject(page, '12 км 3 пк', '90001:12:3')
  await page.getByRole('button', { name: 'Создать проект без сборки' }).click()
  await page.getByRole('button', { name: /Знаки и объекты.*Поле и свойства/ }).click()
  const step = page.getByLabel('Шаг конусов, м')
  await step.fill('0')
  await page.getByRole('button', { name: 'Расставить конусы' }).click()
  await expect(page.getByText('Введите положительный шаг конусов в метрах.')).toBeVisible()
  await step.fill('4')
  await page.getByRole('button', { name: 'Расставить конусы' }).click()
  await expect(page.locator('.print-host .placed-object.cone')).toHaveCount(4)
  await step.fill('10')
  page.once('dialog', (dialog) => dialog.dismiss())
  await page.getByRole('button', { name: 'Заменить ряд конусов' }).click()
  await expect(page.locator('.print-host .placed-object.cone')).toHaveCount(4)
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Заменить ряд конусов' }).click()
  await expect(page.locator('.print-host .placed-object.cone')).toHaveCount(2)
  await page.getByRole('button', { name: 'Добавить стойку' }).click()
  await page.getByRole('button', { name: /Сужение и ограничение скорости/ }).click()
  const field = page.getByLabel('Коды знаков через запятую')
  await expect(field).toHaveValue(/^1\.20\.2.*?, 3\.24/)
  await page.locator('[data-field="placement.distanceMetres"]').fill('40')
  await page.getByRole('button', { name: 'Создать объект' }).click()
  await expect(page.locator('.print-host .placed-object.sign-post')).toHaveCount(1)
})
