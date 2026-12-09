import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { coverageBaseline } from '../coverage-baseline.ts'

const script = fileURLToPath(new URL('../coverage-summary.ts', import.meta.url))
let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'tod-coverage-'))
  mkdirSync(join(root, 'coverage'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function fixture() {
  const measured = { covered: 1, total: 1 }
  const files = Object.fromEntries(
    Object.entries(coverageBaseline).map(([name, counts]) => [
      join(root, name),
      {
        lines: { covered: counts.lines[0], total: counts.lines[1] },
        branches: { covered: counts.branches[0], total: counts.branches[1] },
      },
    ]),
  )
  return {
    ...files,
    total: { lines: measured, branches: measured, statements: measured, functions: measured },
    [join(root, 'src/App.vue')]: { lines: measured, branches: measured },
  }
}

function run(report?: object, outcome = 'success') {
  if (report) writeFileSync(join(root, 'coverage/coverage-summary.json'), JSON.stringify(report))
  return spawnSync(process.execPath, [script], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_SHA: 'a'.repeat(40),
      GITHUB_STEP_SUMMARY: join(root, 'summary.md'),
      VALIDATION_OUTCOME: outcome,
    },
  })
}

it('publishes the measured checkout, scope and passing baseline in both reports', () => {
  const result = run(fixture())
  expect(result.status).toBe(0)
  const summary = readFileSync(join(root, 'summary.md'), 'utf8')
  expect(summary).toContain('a'.repeat(40))
  for (const name of Object.keys(coverageBaseline)) expect(summary).toContain(name)
  expect(summary).toBe(readFileSync(join(root, 'coverage/gate.md'), 'utf8'))
})
it.each(['lines', 'branches'] as const)('fails if one covered %s counter is lost', (key) => {
  const report = fixture()
  report[join(root, 'src/domain/import.ts')]![key].covered--
  const result = run(report)
  expect(result.status).toBe(1)
  expect(result.stdout).toContain(`src/domain/import.ts: ${key} below baseline`)
})
it('fails on an omitted module and an unmeasured Vue file', () => {
  const report = fixture()
  delete report[join(root, 'src/domain/project-schema.ts')]
  report[join(root, 'src/App.vue')]!.lines = { covered: 0, total: 0 }
  const result = run(report)
  expect(result.status).toBe(1)
  expect(result.stdout).toContain('src/domain/project-schema.ts: lines not measured')
  expect(result.stdout).toContain('Unmeasured Vue component')
})
it('requires a report after successful validation and distinguishes a failed validation', () => {
  expect(run().status).toBe(1)
  const failure = run(undefined, 'failure')
  expect(failure.status).toBe(0)
  expect(failure.stdout).toContain('Gate skipped. No coverage report was produced.')
})

it('requires a new branch in a formerly declarative schema to be covered', () => {
  const report = fixture()
  report[join(root, 'src/domain/project-values.ts')]!.branches = { covered: 0, total: 1 }
  expect(run(report).status).toBe(1)
})
