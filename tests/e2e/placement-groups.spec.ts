import { readFileSync } from 'node:fs'
import { expect, test } from './workspace-test'
import { importSchemeJson, exportSchemeJson } from '../../src/domain/import'
import type { Scheme } from '../../src/domain/model'

test('selects objects on A4, copies, mirrors and aligns a group with one undo per command', async ({
  page,
  request,
}) => {
  const scheme = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
  const post = scheme.placements.find((p) => p.kind === 'sign-post')!
  scheme.placements.push({
    ...post,
    id: 3,
    generatedByTemplate: false,
    distance: { by: 'metres', approach: 'left', metres: 70 },
    position: { ...post.position, offsetYSvg: 45 },
  })
  scheme.nextPlacementId = 4
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: 'group.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportSchemeJson(scheme)),
  })
  await page
    .getByRole('navigation', { name: 'Подготовка схемы' })
    .getByRole('button', { name: /Знаки и объекты/ })
    .click()
  const scope = page.getByRole('region', { name: 'Рабочая область объектов' })
  const group = scope.getByRole('region', { name: 'Групповые действия' })
  const hit = (id: number) => scope.locator('[data-placement-id="' + id + '"]')
  const count = scope.locator('[data-placement-id]')
  const copy = group.getByRole('button', { name: 'Копировать выбранное' })
  const repeat = group.getByRole('button', { name: 'Повторить для встречного направления' })
  const align = group.getByRole('button', { name: 'Выровнять стойки в ряд' })
  await group.getByRole('button', { name: 'Выбрать несколько' }).click()
  await hit(2).focus()
  await page.keyboard.press('Space')
  await hit(1).click()
  await expect(hit(2)).toHaveAttribute('aria-pressed', 'true')
  await expect(repeat).toBeDisabled()
  await copy.click()
  await expect(count).toHaveCount(5)
  await expect(hit(4)).toHaveAttribute('aria-pressed', 'true')
  await expect(hit(5)).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Control+z')
  await expect(count).toHaveCount(3)
  await expect(copy).toBeDisabled()

  await hit(3).click()
  await group.getByText('Выбрать из списка', { exact: true }).click()
  await group.getByRole('checkbox', { name: /^№ 1 ·/ }).check()
  const top = (id: number) => hit(id).evaluate((el) => (el as HTMLElement).style.top)
  const originalY = await top(1)
  await align.click()
  await expect.poll(() => top(1)).toBe(await top(3))
  await page.keyboard.press('Control+z')
  await expect.poll(() => top(1)).toBe(originalY)
  await repeat.click()
  await expect(count).toHaveCount(5)
  await expect(hit(4)).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Control+z')
  await expect(count).toHaveCount(3)
  await page.keyboard.press('Control+Shift+z')
  await expect(count).toHaveCount(5)
  await group.getByRole('button', { name: 'Завершить выбор' }).click()
  await page.getByRole('button', { name: 'Сохранить проект', exact: true }).click()
  await expect(page.locator('.save-state')).toHaveText('Сохранён')
  const saved = (
    await (await request.get('http://127.0.0.1:4100/api/projects/' + scheme.id)).json()
  ).scheme as Scheme
  expect(saved.placements.slice(3)).toMatchObject([
    {
      id: 4,
      side: 'up',
      stand: 'right',
      distance: { by: 'metres', approach: 'right', metres: 70 },
    },
    {
      id: 5,
      side: 'up',
      stand: 'right',
      distance: { by: 'marker', approach: 'right', marker: 'd300' },
    },
  ])
  expect(saved.nextPlacementId).toBe(6)
  await hit(1).click()
  await hit(3).click({ modifiers: ['Control'] })
  await expect(hit(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(hit(3)).toHaveAttribute('aria-pressed', 'true')
  await expect(align).toBeEnabled()
  await hit(1).click()
  await expect(align).toBeDisabled()
})
