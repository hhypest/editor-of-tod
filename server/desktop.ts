// Точка входа исполняемого файла (Node.js single executable application).
// Запускает локальный API и интерфейс на 127.0.0.1 и открывает рабочее окно.
// Без упаковки запускается командой `npm run desktop` и берёт интерфейс из `dist/`.
import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { getAsset, isSea } from 'node:sea'
import { resolveDataDirectory, resolvePort } from './app-paths.ts'
import { homedir } from 'node:os'
import { windowHost } from './windows/window-host.ts'
import { createDesktopSession } from './http/desktop-session.ts'
import { databaseIdentity } from './database-identity.ts'
import { DiagnosticsLog } from './diagnostics.ts'
import { DEFAULT_PORT } from './http/server.ts'
import type { StaticFiles } from './http/static-files.ts'
import { launchDesktop } from './desktop-instance.ts'
import { migrationNotice } from './database/migration-notice.ts'

declare const __TOD_VERSION__: string | undefined

const version = typeof __TOD_VERSION__ === 'string' ? __TOD_VERSION__ : 'dev'
const noBrowser = Boolean(process.env.TOD_NO_BROWSER) || process.argv.includes('--no-browser')

function seaFiles(): StaticFiles {
  return async (filename) => Buffer.from(getAsset(`dist/${filename}`))
}

const windows = process.platform === 'win32'

function openBrowser(url: string) {
  execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], (error) => {
    if (error) console.error('Откройте редактор по ссылке: ' + url)
  })
}

async function fail(message: string) {
  process.exitCode = 1
  console.error(message)
  if (windows && !noBrowser) await windowHost(['error'], { TOD_WINDOW_MESSAGE: message })
}

async function main(): Promise<void> {
  const initialPort = resolvePort(process.env.TOD_PORT, DEFAULT_PORT)
  console.log(`Редактор схем ОДД ${version}`)

  process.umask(0o077)
  let portableNote = ''
  let chosenPath = process.env.TOD_DATABASE_PATH
  if (!chosenPath) {
    const location = resolveDataDirectory(dirname(process.execPath))
    chosenPath = join(location.directory, 'registry.sqlite')
    if (!location.portable) {
      portableNote =
        'Папка программы недоступна для записи, данные хранятся в профиле пользователя.'
    }
  }
  const databasePath = chosenPath

  const session = createDesktopSession(noBrowser ? process.env.TOD_HEADLESS_LAUNCH_KEY : undefined)
  const launched = await launchDesktop(databasePath, initialPort, {
    session,
    staticFiles: isSea() ? seaFiles() : undefined,
    diagnostics: () =>
      new DiagnosticsLog(join(dirname(databasePath), 'diagnostics.jsonl'), {
        version,
        mode: isSea() ? 'exe' : 'npm run desktop',
      }),
  })
  const origin = 'http://127.0.0.1:' + launched.port
  if (launched.running) {
    if (!noBrowser) {
      if (windows) process.exitCode = await windowHost(['open', String(launched.port)])
      else openBrowser(origin)
    }
    return
  }
  const { server, store, release, port } = launched
  const notice = [portableNote, migrationNotice(store)].filter(Boolean).join('\n')
  const url = origin + session.entry
  let closing = false
  function shutdown() {
    if (closing) return
    closing = true
    void server.closeAndDrain().then(() => {
      try {
        store.close()
      } finally {
        release()
      }
    })
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) {
    process.on(signal, shutdown)
  }
  server.once('error', (error) => {
    shutdown()
    void fail(error.message)
  })
  try {
    if (windows && !noBrowser) {
      const profile = join(
        process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
        'editor-of-tod',
        'private-data',
        'browser',
        databaseIdentity(databasePath),
      )
      process.exitCode = await windowHost(['run', String(port), String(process.pid)], {
        TOD_WINDOW_URL: url,
        TOD_WINDOW_PROFILE: profile,
        TOD_WINDOW_DATA: dirname(databasePath),
        TOD_WINDOW_MESSAGE: notice,
      })
      shutdown()
    } else {
      console.log('Данные: ' + databasePath)
      if (notice) console.log(notice)
      if (noBrowser) {
        if (!process.env.TOD_HEADLESS_LAUNCH_KEY) console.log('Одноразовая ссылка запуска: ' + url)
      } else openBrowser(url)
    }
  } catch (error) {
    shutdown()
    throw error
  }
}

main().catch((error: unknown) =>
  fail('Редактор не запущен: ' + (error instanceof Error ? error.message : String(error))),
)
