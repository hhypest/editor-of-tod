import type { Scheme } from '../domain/model'
import type { NormativeRules } from '../domain/normative-parameters'
import type { ReviewFinding } from '../shared/review-finding'
import { reviewScheme } from '../domain/review-scheme'
import { markState, type MarkState } from '../domain/review-marks'
import {
  inspectReleaseData,
  sheetTextProblems,
  type ReleaseIssue,
} from '../domain/release-readiness'

export type { ReviewFinding } from '../shared/review-finding'

export type { ReleaseIssue } from '../domain/release-readiness'

export interface ReviewReport {
  findings: ReviewFinding[]
  toFill: ReviewFinding[]
  toVerify: { finding: ReviewFinding; state: MarkState }[]
  unchecked: ReviewFinding[]
  markedCount: number
  releaseData: ReturnType<typeof inspectReleaseData>
}

/** Additional findings describe the current local PU-66 status, including pending status reads. */
export function reviewProject(
  scheme: Scheme,
  rules: NormativeRules,
  additional: readonly ReviewFinding[] = [],
): ReviewReport {
  const findings = [...reviewScheme(scheme, rules), ...additional]
  const toFill = findings.filter((f) => f.kind === 'fill')
  const toVerify = findings
    .filter((f) => f.kind === 'verify')
    .map((finding) => ({ finding, state: markState(scheme, finding) }))
  const unchecked = toVerify
    .filter((item) => item.state.status !== 'marked')
    .map((item) => item.finding)
  return {
    findings,
    toFill,
    toVerify,
    unchecked,
    markedCount: toVerify.length - unchecked.length,
    releaseData: inspectReleaseData(scheme, rules),
  }
}

/** The sheet supplies its rendered labels and output blockers after layout and catalog checks. */
export function reviewSheetRelease(
  report: Pick<ReviewReport, 'releaseData' | 'unchecked'>,
  labels: readonly string[],
  drawingIssues: readonly ReleaseIssue[],
) {
  const textIssues = sheetTextProblems(labels, report.releaseData.reportedMarkers).map(
    (message) => ({ message }),
  )
  const issues: ReleaseIssue[] = [...drawingIssues, ...report.releaseData.issues, ...textIssues]
  return { issues, ready: issues.length === 0 && report.unchecked.length === 0 }
}
