import type { DecisionEvidence } from './decision-evidence-schema.ts'
import type { RoadLayout, RoadObjectLink } from './road-layout.ts'
import type {
  Crossing,
  ElementPlacement,
  ProjectParameters,
  ProjectSource,
  SignImages,
  SignPlacement,
  Template,
  TitleBlock,
} from './project-values.ts'

export type { Approach, DistanceMarker, PostDistance } from './post-distance.ts'
export type { Crossing, SignPlacement, Template, TitleBlock, WorkZone } from './project-values.ts'

/** Рабочая модель редактора. Правила чтения и порядок полей JSON задаёт граница формата. */
export interface Scheme {
  schemaVersion: 17
  id: string
  createdAt: string
  template: Template & { projectionVersion: 'draft-1' | 'draft-2' }
  titleBlock: TitleBlock
  placements: (SignPlacement | ElementPlacement)[]
  nextPlacementId: number
  signImages: SignImages
  crossing: Crossing
  parameters: ProjectParameters
  source: ProjectSource
  reviewMarks: Record<string, { fingerprint: string; markedAt: string }>
  decisionEvidence: DecisionEvidence
  roadLayout: RoadLayout
  roadObjectExclusions?:
    | {
        objects: { post: SignPlacement; link: RoadObjectLink }[]
        placementOrder: number[]
        linkOrder: number[]
      }
    | undefined
}
