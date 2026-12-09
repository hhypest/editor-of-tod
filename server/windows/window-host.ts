import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getAsset, isSea } from 'node:sea'
import { fileURLToPath } from 'node:url'
import { compileWindowHost } from './compile-window-host.ts'

export async function windowHost(args: string[], environment: NodeJS.ProcessEnv = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'editor-of-tod-window-'))
  const file = join(directory, 'WindowHost.exe')
  try {
    if (isSea()) writeFileSync(file, Buffer.from(getAsset('WindowHost.exe')), { flag: 'wx' })
    else compileWindowHost(fileURLToPath(new URL('./WindowHost.cs', import.meta.url)), file)
    return await new Promise<number>((resolve, reject) => {
      const host = spawn(file, args, {
        env: { ...process.env, ...environment },
        windowsHide: true,
        stdio: 'ignore',
      })
      host.once('error', reject)
      host.once('exit', (code) => resolve(code ?? 1))
    })
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}
