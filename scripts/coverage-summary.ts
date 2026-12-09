import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { baselineSha, coverageBaseline } from './coverage-baseline.ts'

type Metric = { covered: number; total: number }
type FileMetrics = Record<'lines' | 'statements' | 'functions' | 'branches', Metric>

function measured(metric?: Metric): metric is Metric {
  return (
    !!metric &&
    Number.isSafeInteger(metric.covered) &&
    Number.isSafeInteger(metric.total) &&
    metric.total > 0 &&
    metric.covered >= 0 &&
    metric.covered <= metric.total
  )
}

function ratio(covered: number, total: number) {
  if (total === 0) return '0/0 (no branches)'
  return `${covered}/${total} (${((100 * covered) / total).toFixed(2)}%)`
}

const sha =
  process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const summary = ['### Test coverage', '', `Checkout: \`${sha}\` · baseline: \`${baselineSha}\``, '']
const problems: string[] = []
const reportFile = 'coverage/coverage-summary.json'
const outcome = process.env.VALIDATION_OUTCOME ?? 'success'
if (outcome !== 'success') {
  summary.push(
    `Validation: ${outcome}. Gate skipped. ${existsSync(reportFile) ? 'Available coverage is diagnostic only.' : 'No coverage report was produced.'}`,
  )
} else if (!existsSync(reportFile)) {
  problems.push('Successful validation did not produce coverage/coverage-summary.json.')
} else {
  const report: Record<string, FileMetrics> = JSON.parse(readFileSync(reportFile, 'utf8'))
  const files = new Map(
    Object.entries(report)
      .filter(([key]) => key !== 'total')
      .map(([key, value]) => [resolve(key), value]),
  )
  const components = [...files].filter(([path]) => path.endsWith('.vue'))
  if (!components.length) problems.push('No Vue components measured.')
  for (const [path, metrics] of components) {
    if (!measured(metrics.lines)) problems.push(`Unmeasured Vue component: ${path}`)
  }
  summary.push('| Metric | Overall coverage |', '| --- | --- |')
  for (const key of ['lines', 'statements', 'functions', 'branches'] as const) {
    const metric = report.total?.[key]
    if (measured(metric)) summary.push(`| ${key} | ${ratio(metric.covered, metric.total)} |`)
    else problems.push(`Invalid or missing overall metric: ${key}`)
  }
  summary.push(
    '',
    '| Protected file | Metric | Measured | Minimum | Result |',
    '| --- | --- | --- | --- | --- |',
  )
  for (const [path, minimum] of Object.entries(coverageBaseline)) {
    const metrics = files.get(resolve(path))
    for (const key of ['lines', 'branches'] as const) {
      const metric = metrics?.[key]
      const [covered, total] = minimum[key]
      // A declarative schema can have no branches. A missing metric still fails, and
      // any branch introduced later must be covered until its baseline is reviewed.
      const branchless = key === 'branches' && total === 0
      const valid = (branchless && metric?.total === 0 && metric.covered === 0) || measured(metric)
      const passes =
        valid &&
        (branchless
          ? metric.covered === metric.total
          : metric.covered * total >= covered * metric.total)
      summary.push(
        `| \`${path}\` | ${key} | ${valid ? ratio(metric.covered, metric.total) : 'unmeasured'} | ${ratio(covered, total)} | ${passes ? 'pass' : 'FAIL'} |`,
      )
      if (!passes) problems.push(`${path}: ${key} ${valid ? 'below baseline' : 'not measured'}`)
    }
  }
}
if (problems.length) {
  summary.push('', ...problems.map((problem) => `- ${problem}`))
  process.exitCode = 1
}
const markdown = summary.join('\n') + '\n'
console.log(markdown)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown)
mkdirSync('coverage', { recursive: true })
writeFileSync('coverage/gate.md', markdown)
