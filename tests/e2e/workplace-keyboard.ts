import type { Locator, Page } from '@playwright/test'
import { expect } from './browser-test'

/** Follow the browser tab order, including disabled controls, popovers and conditional steps. */
export async function tabTo(page: Page, target: Locator, backwards = false) {
  await expect(target).toBeVisible()
  for (let i = 0; i < 160; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) break
    await page.keyboard.press(backwards ? 'Shift+Tab' : 'Tab')
  }
  await expect(target).toBeFocused()
  await expect(target).toHaveCSS('outline-style', 'solid')
  await expect(target).toBeInViewport()
}

export async function expectWorkplaceToFit(page: Page) {
  const size = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }))
  expect(size.content).toBeLessThanOrEqual(size.width + 1)
}
