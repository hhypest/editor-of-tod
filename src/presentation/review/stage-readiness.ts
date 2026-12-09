import type { ReviewFinding, ReviewReport } from '../../application/review-report'
import type { EditorStage } from '../editor-navigation'
import { mapReviewTarget } from './map-review-target'

export type StageReadiness = { fill: ReviewFinding[]; verify: ReviewFinding[] }

function stageFor({ id, path }: ReviewFinding): EditorStage {
  if (path === 'signImages' || path === 'roadLayout.nodes' || path === 'source.originalJson')
    return 'objects'
  // A missing active PDD edition redirects the action to the library. The project stage
  // still owns the same check, regardless of whether the edition is available locally.
  const { view } = mapReviewTarget({ id, path })
  return view === 'registries' ? 'review' : view
}

export function stageReadiness(report: ReviewReport): Record<EditorStage, StageReadiness> {
  const stages: Record<EditorStage, StageReadiness> = {
    source: { fill: [], verify: [] },
    geometry: { fill: [], verify: [] },
    objects: { fill: [], verify: [] },
    review: { fill: [], verify: [] },
  }
  for (const finding of report.toFill) stages[stageFor(finding)].fill.push(finding)
  for (const finding of report.unchecked) stages[stageFor(finding)].verify.push(finding)
  return stages
}
