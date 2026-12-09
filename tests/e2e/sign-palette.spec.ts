import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { expect, test } from './workspace-test'
import { importSchemeJson, exportSchemeJson } from '../../src/domain/import'

test('sign palette adds by picture and name to the dropped or keyboard-selected post and supports undo', async ({
  page,
  request,
}) => {
  const scheme = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
  const post = scheme.placements.find((p) => p.kind === 'sign-post')!
  const first = {
    ...post,
    signIds: ['3.24_40'],
    distance: null,
    position: { anchor: 'abs' as const, offsetXSvg: 420, offsetYSvg: 0 },
  }
  const second = {
    ...first,
    id: scheme.nextPlacementId++,
    position: { ...first.position, offsetXSvg: first.position.offsetXSvg + 160 },
  }
  scheme.placements = [first, second]
  const png = new PNG({ width: 8, height: 8 })
  png.data.fill(192)
  const codes = ['1.25', '1.20.2_ж', '1.20.3', '3.24', '9.99']
  await page.route('**/api/signs', (route) =>
    route.fulfill({ json: codes.map((code) => ({ code, revision: 3, width: 8, height: 8 })) }),
  )
  await page.route(/\/api\/signs\/[^/]+\/image(?:\?|$)/, (route) =>
    route.fulfill({ contentType: 'image/png', body: PNG.sync.write(png) }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Открыть файл', exact: true }).click()
  await page.locator('#scheme-file').setInputFiles({
    name: 'palette.json',
    mimeType: 'application/json',
    buffer: Buffer.from(exportSchemeJson(scheme)),
  })
  await page
    .getByRole('navigation', { name: 'Подготовка схемы' })
    .getByRole('button', { name: /Знаки и объекты/ })
    .click()
  const field = page.getByRole('region', { name: 'Рабочая область объектов' })
  const palette = field.getByRole('region', { name: 'Палитра знаков' })
  const search = palette.getByRole('searchbox')
  const target = palette.getByRole('combobox', { name: 'Стойка для добавления знака' })
  await target.selectOption(String(first.id))
  await search.fill('ДОРОЖНЫЕ работы')
  const work = palette.getByRole('button', { name: /Дорожные работы/ })
  await expect(work.locator('img')).toHaveAttribute('src', /1\.25\/image\?.*rev=3/)
  await expect
    .poll(() => work.locator('img').evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBe(8)
  const byId = (id: number) =>
    field.getByRole('button', { name: new RegExp('^Стойка № ' + id + ':') })
  await work.dragTo(byId(second.id))
  await expect(byId(second.id)).toHaveAccessibleName(new RegExp('3\\.24_40, 1\\.25$'))
  await expect(byId(first.id)).toHaveAccessibleName(/3\.24_40$/)
  await search.fill('СУЖЕНИЕ')
  await search.press('Tab')
  const narrowing = palette.getByRole('button', { name: /Сужение дороги справа/ })
  await expect(narrowing).toBeFocused()
  await narrowing.press('Enter')
  await expect(byId(first.id)).toHaveAccessibleName(/3\.24_40, 1\.20\.2_ж$/)
  await narrowing.press('Control+z')
  await expect(byId(first.id)).toHaveAccessibleName(/3\.24_40$/)
  await expect(byId(second.id)).toHaveAccessibleName(/3\.24_40, 1\.25$/)
  await narrowing.press('Control+y')
  await search.fill('9.99')
  await expect(palette.getByRole('button', { name: /Название не указано.*9\.99/ })).toBeVisible()
  await search.fill('несуществующее название')
  await expect(palette.getByText(/Совпадений нет/)).toBeVisible()
  await page.getByRole('button', { name: 'Сохранить проект', exact: true }).click()
  await expect(page.locator('.save-state')).toHaveText('Сохранён')
  const saved = await (await request.get('http://127.0.0.1:4100/api/projects/' + scheme.id)).json()
  expect(
    saved.scheme.placements.map((p: typeof first) => [p.id, p.signIds, p.position, p.distance]),
  ).toEqual([
    [first.id, ['3.24_40', '1.20.2_ж'], first.position, first.distance],
    [second.id, ['3.24_40', '1.25'], second.position, second.distance],
  ])
  await page.getByRole('button', { name: 'Добавить стойку', exact: true }).click()
  const form = page.locator('form.properties')
  const draftPalette = form.getByRole('region', { name: 'Палитра знаков' })
  await expect(target).toBeDisabled()
  await draftPalette.getByRole('searchbox').fill('работы')
  await draftPalette.getByRole('button', { name: /Дорожные работы/ }).press('Enter')
  await expect(form.locator('[data-field="placement.signCodes"]')).toHaveValue('1.25')
  await expect(byId(scheme.nextPlacementId)).toHaveCount(0)
  await form.locator('[data-field="placement.distanceMetres"]').fill('40')
  await form.getByRole('button', { name: 'Применить объект' }).click()
  await expect(byId(scheme.nextPlacementId)).toHaveAccessibleName(/1\.25$/)
})
