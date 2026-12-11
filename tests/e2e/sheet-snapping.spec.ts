import { readFileSync } from 'node:fs'
import { expect, test } from './workspace-test'
import { importSchemeJson, exportSchemeJson } from '../../src/domain/import'
import { anchorCoordinates } from '../../src/domain/placement-workspace'

test('sheet drag previews snapping, both conflicting posts and the sheet boundary; separation is undoable', async ({
  page,
}) => {
  const scheme = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
  const original = scheme.placements.find((p) => p.kind === 'sign-post')!
  const post = {
    ...original,
    generatedByTemplate: false,
    distance: null,
    distanceLabel: null,
    signIds: ['1.25'],
    position: { anchor: 'abs' as const, offsetXSvg: 300, offsetYSvg: 0 },
  }
  const partner = {
    ...post,
    id: scheme.nextPlacementId++,
    position: { ...post.position, offsetXSvg: 400 },
  }
  scheme.placements = [post, partner, ...scheme.placements.filter((p) => p.kind === 'element')]
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: 'sheet-snapping.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportSchemeJson(scheme)),
  })
  await page
    .getByRole('navigation', { name: 'Подготовка схемы' })
    .getByRole('button', { name: /Знаки и объекты/ })
    .click()
  const scope = page.getByRole('region', { name: 'Рабочая область объектов' })
  await scope.getByLabel('Масштаб просмотра').selectOption('0.5')
  const hit = scope.locator('[data-placement-id="1"]')
  async function pointer() {
    await hit.scrollIntoViewIfNeeded()
    const box = (await hit.boundingBox())!
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    return point
  }
  let point = await pointer()
  await page.mouse.move(point.x + 50, point.y)
  await expect(scope.locator('[data-sheet-conflict]')).toHaveCount(2)
  await expect(scope.locator('[data-sheet-overlaps]')).toContainText('1, 3')
  await page.mouse.up()
  await scope.getByRole('button', { name: 'Развести стойки' }).click()
  await expect(scope.locator('[data-sheet-conflict]')).toHaveCount(0)
  await hit.focus()
  await page.keyboard.press('Control+z')
  await expect(scope.locator('[data-sheet-conflict]')).toHaveCount(2)
  await page.keyboard.press('Control+z')
  await expect(scope.locator('[data-sheet-conflict]')).toHaveCount(0)
  point = await pointer()
  const dx = (anchorCoordinates(scheme).L0 - 300) * 0.5
  await page.mouse.move(point.x + dx + 2, point.y)
  await expect(scope.locator('[data-snap-guide="L0"]')).toHaveAttribute(
    'x1',
    String(anchorCoordinates(scheme).L0),
  )
  await expect(scope.locator('.snap-guides')).toBeVisible()
  await page.mouse.up()
  const xInput = scope.locator('[data-field="placement.x"]')
  await expect(xInput).toHaveValue(String(anchorCoordinates(scheme).L0))
  await page.keyboard.press('Control+z')
  await expect(xInput).toHaveValue('300')
  point = await pointer()
  await page.keyboard.down('Alt')
  await page.mouse.move(point.x + dx + 3, point.y)
  await expect(scope.locator('[data-snap-guide]')).toHaveCount(0)
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await expect(xInput).toHaveValue(String(anchorCoordinates(scheme).L0 + 6))
  await page.keyboard.press('Control+z')
  await expect(xInput).toHaveValue('300')
  point = await pointer()
  await page.mouse.move(point.x - 155, point.y)
  await expect(scope.locator('[data-sheet-outside]')).toContainText('№ 1')
  await page.mouse.up()
  await page.keyboard.press('Control+z')
  await expect(scope.locator('[data-sheet-outside]')).toHaveCount(0)
})
