import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

/** Build the tray host against system Windows Forms. On Linux the cross-compiler is Mono. */
export function compileWindowHost(source: string, output: string) {
  const windows = process.platform === 'win32'
  const compiler = windows
    ? join(process.env.SystemRoot!, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
    : 'mcs'
  execFileSync(compiler, [
    '-nologo',
    '-target:winexe',
    '-optimize+',
    '-reference:System.Windows.Forms.dll',
    '-reference:System.Drawing.dll',
    '-reference:System.Management.dll',
    '-out:' + output,
    source,
  ])
}
