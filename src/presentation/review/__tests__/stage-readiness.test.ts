import { expect, it } from 'vitest'
import sample from '../../../../tests/fixtures/review-b34-v4.json?raw'
import { reviewProject } from '../../../application/review-report'
import { importSchemeJson } from '../../../domain/import'
import { PROTOTYPE_RULES } from '../../../domain/normative-parameters'
import { setMark } from '../../../domain/review-marks'
import { stageReadiness } from '../stage-readiness'

it('keeps blocked checks with their project stage and returns a stale check to the same stage', () => {
  const scheme = importSchemeJson(sample).scheme
  const report = reviewProject(scheme, PROTOTYPE_RULES)
  const stages = stageReadiness(report)
  expect(stages.geometry.verify).toContainEqual(
    expect.objectContaining({ id: 'pdd-speed', markBlocked: expect.any(String) }),
  )
  expect(stages.objects.verify).toContainEqual(
    expect.objectContaining({ id: 'pdd-crossing', markBlocked: expect.any(String) }),
  )
  expect(stages.objects.verify).toContainEqual(expect.objectContaining({ id: 'signs' }))
  const marked = setMark(scheme, report.findings, 'template', true)
  expect(
    stageReadiness(reviewProject(marked, PROTOTYPE_RULES)).objects.verify.map(
      (finding) => finding.id,
    ),
  ).not.toContain('template')
  marked.parameters.yellowTemporarySigns = !marked.parameters.yellowTemporarySigns
  const changed = reviewProject(marked, PROTOTYPE_RULES)
  expect(changed.toVerify.find((item) => item.finding.id === 'template')?.state.status).toBe(
    'stale',
  )
  expect(stageReadiness(changed).objects.verify.map((finding) => finding.id)).toContain('template')
})
