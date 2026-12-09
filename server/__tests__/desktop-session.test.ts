import { once } from 'node:events'
import { createConnection } from 'node:net'
import { expect, it } from 'vitest'
import { createDesktopSession } from '../http/desktop-session'
import { launchDesktop } from '../desktop-instance'

it('exchanges one desktop link for private access to data and binary routes on this origin', async () => {
  const session = createDesktopSession()
  const instance = await launchDesktop(':memory:', 0, { session })
  if (instance.running) throw new Error('Expected isolated instance')
  const origin = 'http://127.0.0.1:' + instance.port
  const get = (path: string, headers = {}) => fetch(origin + path, { headers, redirect: 'manual' })
  try {
    for (const path of ['/api/projects', '/api/documents/1/pdf', '/api/signs/1/image'])
      expect((await get(path)).status).toBe(403)
    expect((await get('/desktop/start?key=unknown')).status).toBe(403)
    const start = await get(session.entry)
    expect(start.status).toBe(303)
    expect(start.headers.get('location')).toBe('/')
    const cookieHeader = start.headers.getSetCookie()[0]!
    expect(cookieHeader).toMatch(/HttpOnly; SameSite=Strict; Path=\/api\//)
    const cookie = cookieHeader.split(';')[0]!
    expect((await get(session.entry)).status).toBe(403)
    expect((await get('/api/projects', { cookie, 'sec-fetch-site': 'same-origin' })).status).toBe(
      200,
    )
    expect((await get('/api/projects', { cookie, 'sec-fetch-site': 'same-site' })).status).toBe(403)
    expect(
      (
        await fetch(origin + '/api/backup', {
          method: 'POST',
          headers: { cookie, Origin: 'http://127.0.0.1:5173' },
        })
      ).status,
    ).toBe(403)
    expect((await get('/api/status', { 'sec-fetch-site': 'same-origin' })).status).toBe(403)
    expect((await get('/api/status')).status).toBe(200)
  } finally {
    await instance.server.closeAndDrain()
    instance.store.close()
    instance.release()
  }
})

it('stops with a speculative browser connection and waits for accepted work', async () => {
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<Buffer>()
  const instance = await launchDesktop(':memory:', 0, {
    staticFiles: () => {
      started.resolve()
      return finish.promise
    },
  })
  if (instance.running) throw new Error('Expected isolated instance')
  const idle = createConnection(instance.port, '127.0.0.1')
  try {
    await once(idle, 'connect')
    const client = new AbortController()
    const page = fetch('http://127.0.0.1:' + instance.port, { signal: client.signal }).catch(
      () => undefined,
    )
    await started.promise
    client.abort()
    await page
    let stopped = false
    const shutdown = instance.server.closeAndDrain().then(() => {
      stopped = true
    })
    await once(idle, 'close')
    expect(stopped).toBe(false)
    finish.resolve(Buffer.from('test'))
    await shutdown
    expect(stopped).toBe(true)
  } finally {
    idle.destroy()
    finish.resolve(Buffer.from('test'))
    instance.store.close()
    instance.release()
  }
})
