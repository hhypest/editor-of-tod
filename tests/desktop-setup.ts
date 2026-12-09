import { request } from '@playwright/test'

/** Give each isolated test context the same authorized desktop session as the app window. */
export default async function setup() {
  const api = await request.newContext()
  try {
    const response = await api.get('http://127.0.0.1:4100/desktop/start', {
      params: { key: process.env.TOD_HEADLESS_LAUNCH_KEY! },
      maxRedirects: 0,
    })
    if (response.status() !== 303) throw new Error('Не удалось открыть сессию проверяемого exe.')
    await api.storageState({ path: process.env.TOD_E2E_STORAGE! })
  } finally {
    await api.dispose()
  }
}
