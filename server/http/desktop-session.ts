import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { RequestError } from './request-error.ts'

const secret = () => randomBytes(32).toString('hex')

/** Exchange the launch URL once. Only the session cookie reaches API and binary requests. */
export function createDesktopSession(launchKey = secret()) {
  const credential = secret()
  let unused = true
  return {
    entry: '/desktop/start?key=' + launchKey,
    authorize(req: IncomingMessage, res: ServerResponse, url: URL, port: number): boolean {
      const site = req.headers['sec-fetch-site']
      const host = '127.0.0.1:' + port
      if (req.headers.host !== host) throw new RequestError(403, 'Откройте окно редактора.')
      if (url.pathname === '/desktop/start') {
        if (req.method !== 'GET' || !unused || url.searchParams.get('key') !== launchKey)
          throw new RequestError(403, 'Ссылка запуска больше не действует.')
        unused = false
        res.writeHead(303, {
          Location: '/',
          'Set-Cookie':
            'tod_session_' + port + '=' + credential + '; HttpOnly; SameSite=Strict; Path=/api/',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        })
        res.end()
        return true
      }
      res.setHeader('X-Frame-Options', 'DENY')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      if (!url.pathname.startsWith('/api/')) return false
      // CLI instance discovery, including older executables. This route only identifies a running database.
      if (url.pathname === '/api/status' && req.method === 'GET' && !site && !req.headers.origin)
        return false
      const cookie = 'tod_session_' + port + '=' + credential
      if (
        !req.headers.cookie?.split(/;\s*/).includes(cookie) ||
        (site && site !== 'same-origin') ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)
      )
        throw new RequestError(403, 'Запустите редактор, чтобы открыть данные.')
      return false
    },
  }
}
export type DesktopSession = ReturnType<typeof createDesktopSession>
