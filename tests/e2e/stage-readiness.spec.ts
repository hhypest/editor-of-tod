import { readFileSync } from 'node:fs'
import { expect, test } from './workspace-test'
import { exportSchemeJson, importSchemeJson } from '../../src/domain/import'

test('stage readiness matches the review and explains outstanding work before advancing', async ({
  page,
}) => {
  const scheme = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
  scheme.parameters.locationText = ''
  await page.goto('/')
  const steps = page.getByRole('navigation', { name: 'Подготовка схемы' })
  await expect(steps.getByText(/Заполнить:/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: 'readiness.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportSchemeJson(scheme)),
  })
  const source = steps.getByRole('button', { name: /Исходные данные/ })
  const geometry = steps.getByRole('button', { name: /Схема движения/ })
  const review = steps.getByRole('button', { name: /Проверка и лист/ })
  const nav = page.getByRole('navigation', { name: 'Переход между этапами' })
  await source.click()
  await expect(source).toContainText('Заполнить: 1 · Проверить: 1')
  await nav.getByRole('button', { name: /Далее/ }).click()
  await expect(nav.getByRole('heading')).toBeFocused()
  await expect(nav.getByRole('listitem')).toHaveText([
    'Место работ и направления — Не заполнено: участок.',
    'Данные переезда',
  ])
  await nav.getByRole('button', { name: /Продолжить/ }).click()
  await expect(geometry).toHaveAttribute('aria-current', 'step')
  await expect(page.getByRole('group', { name: 'Основное', exact: true })).toBeVisible()
  const advanced = page.getByText('Дополнительно', { exact: true })
  await expect(page.getByText('Обоснование решений и источники', { exact: true })).toBeHidden()
  await advanced.focus()
  await advanced.press('Enter')
  await expect(page.getByText('Обоснование решений и источники', { exact: true })).toBeVisible()

  await review.click()
  const checklist = page.getByRole('region', { name: 'Проверка заполнения черновика' })
  const counts = await steps.locator('.step-count').allTextContents()
  expect(counts).toHaveLength(4)
  const totals = counts.map((text) => text.match(/\d+/g)!.map(Number))
  expect(totals.reduce((sum, pair) => sum + pair[0]!, 0)).toEqual(
    await checklist.locator('ul:not(.checks) > li').count(),
  )
  expect(totals.reduce((sum, pair) => sum + pair[1]!, 0)).toEqual(
    await checklist.locator('input:not(:checked)').count(),
  )
  expect(await checklist.locator('input:disabled:not(:checked)').count()).toBeGreaterThan(0)
  const crossing = checklist.locator('[data-check="crossing"]').getByRole('checkbox')
  await crossing.check()
  await expect(source).toContainText('Заполнить: 1 · Проверить: 0')
  await crossing.uncheck()
  await expect(source).toContainText('Заполнить: 1 · Проверить: 1')
  await crossing.check()
  await source.click()
  const location = page.locator('[data-field="parameters.locationText"]')
  await location.fill('Учебный участок')
  await location.press('Tab')
  await expect(source).toContainText('Заполнить: 0 · Проверить: 0')
  await nav.getByRole('button', { name: /Далее/ }).click()
  await expect(geometry).toHaveAttribute('aria-current', 'step')
  await expect(nav.getByRole('heading')).toHaveCount(0)
})
