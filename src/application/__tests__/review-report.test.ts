import { describe, expect, it } from 'vitest'
import b33 from '../../../tests/fixtures/review-b33-v4.json?raw'
import b34 from '../../../tests/fixtures/review-b34-v4.json?raw'
import { importSchemeJson } from '../../domain/import'
import { PROTOTYPE_RULES } from '../../domain/normative-parameters'
import { setMark } from '../../domain/review-marks'
import { reviewProject, reviewSheetRelease, type ReviewFinding } from '../review-report'

describe('shared review report', () => {
  it.each([b33, b34])(
    'preserves local registry marks across reviews of an imported scheme',
    (json) => {
      const scheme = importSchemeJson(json).scheme
      const finding: ReviewFinding = {
        id: 'pu66-status',
        kind: 'verify',
        title: 'Проверить привязку',
        detail: 'Учебная карточка',
        path: 'crossing',
        basis: 'first',
      }
      const initial = reviewProject(scheme, PROTOTYPE_RULES, [finding])
      expect(initial.findings.at(-1)).toEqual(finding)
      expect(initial.unchecked).toContain(finding)
      const marked = setMark(scheme, initial.findings, finding.id, true)
      const current = reviewProject(marked, PROTOTYPE_RULES, [finding])
      expect(current.toVerify.at(-1)?.state.status).toBe('marked')
      expect(current.unchecked).not.toContain(finding)
      expect(current.markedCount).toBe(initial.markedCount + 1)
      expect(current.toVerify.length + current.toFill.length).toBe(current.findings.length)
      const changed = reviewProject(marked, PROTOTYPE_RULES, [{ ...finding, basis: 'second' }])
      expect(changed.toVerify.at(-1)?.state.status).toBe('stale')
      expect(changed.unchecked.at(-1)?.id).toBe(finding.id)
      const pending = reviewProject(marked, PROTOTYPE_RULES, [
        { ...finding, markBlocked: 'Загрузка' },
      ])
      expect(pending.toVerify.at(-1)?.state).toEqual({ status: 'blocked', reason: 'Загрузка' })
      expect(pending.markedCount).toBe(initial.markedCount)
    },
  )

  it('combines review, rendered text and drawing conditions at release', () => {
    const report = reviewProject(importSchemeJson(b34).scheme, PROTOTYPE_RULES)
    const complete = {
      ...report,
      unchecked: [],
      releaseData: { issues: [], reportedMarkers: [] },
    }
    expect(reviewSheetRelease(complete, [], []).ready).toBe(true)
    expect(reviewSheetRelease(complete, [], [{ message: 'Пересечение объектов' }]).ready).toBe(
      false,
    )
    expect(reviewSheetRelease({ ...complete, unchecked: report.unchecked }, [], []).ready).toBe(
      false,
    )
    const missingDistance = {
      ...complete,
      releaseData: {
        issues: [{ message: 'Расстояние не задано', placementIds: [23] }],
        reportedMarkers: ['{d50}'],
      },
    }
    const release = reviewSheetRelease(missingDistance, ['{d50}', '{extra}', '{extra}'], [])
    expect(release.ready).toBe(false)
    expect(release.issues).toEqual([
      { message: 'Расстояние не задано', placementIds: [23] },
      {
        message:
          'В надписях листа осталась незаполненная подстановка {extra}. Замените её значением.',
      },
    ])
  })
})
