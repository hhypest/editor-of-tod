import { expect, test } from './workspace-test'

test('drag and edit a legacy annotation on the A4 drawing, undo and compare the printed geometry', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles('tests/fixtures/manual-v1.json')
  const stages = page.getByRole('navigation', { name: 'Подготовка схемы' })
  await stages.getByRole('button', { name: /Знаки и объекты/ }).click()
  const workspace = page.getByRole('region', { name: 'Рабочая область объектов' })
  const hit = workspace.locator('[data-placement-id="2"]')
  const glyph = workspace.locator('[data-object-id="2"] text')
  const originalX = Number(await glyph.getAttribute('x'))
  let expectedX = originalX
  for (const zoom of [0.5, 1]) {
    await workspace.getByLabel('Масштаб просмотра').selectOption(String(zoom))
    await hit.scrollIntoViewIfNeeded()
    const box = (await hit.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 20 * zoom, y)
    expectedX += 20
    await expect(glyph).toHaveAttribute('x', String(expectedX))
    await page.mouse.up()
    await expect(hit).toHaveAttribute('aria-pressed', 'true')
  }
  const input = workspace.getByLabel('Текст надписи')
  await input.fill('После переноса')
  await input.press('Tab')
  await expect(glyph).toHaveText('После переноса')
  await hit.focus()
  await page.keyboard.press('Control+z')
  await expect(glyph).toHaveText('Ручная правка')
  await expect(glyph).toHaveAttribute('x', String(expectedX))
  await page.keyboard.press('Control+z')
  await expect(glyph).toHaveAttribute('x', String(expectedX - 20))
  const y = await glyph.getAttribute('y')
  await stages.getByRole('button', { name: /Проверка и лист/ }).click()
  const printed = page.locator('.print-host .sheet-paper [data-object-id="2"] text')
  await expect(printed).toBeVisible()
  await expect(printed).toHaveText('Ручная правка')
  await expect(printed).toHaveAttribute('x', String(expectedX - 20))
  await expect(printed).toHaveAttribute('y', y!)
})
