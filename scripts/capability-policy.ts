/** File-level entry points in the existing tree. All other listed files are private to the owner. */
export type Capability = 'project' | 'sheet' | 'review' | 'normative' | 'pu66' | 'signs' | 'shared'

const files = new Map<string, { owner: Capability; public: boolean }>()
function register(
  owner: Capability,
  directory: string,
  visibility: 'public' | 'private',
  names: string,
) {
  for (const name of names.trim().split(/\s+/)) {
    const path = `${directory}/${name}.ts`
    if (files.has(path)) throw new Error(`Duplicate capability owner: ${path}`)
    files.set(path, { owner, public: visibility === 'public' })
  }
}

register(
  'shared',
  'src/domain',
  'public',
  'number-format evidence-fingerprint zone-geometry sheet-space',
)
register('shared', 'src/shared', 'public', 'diagnostic-data review-finding')
register('shared', 'src/shared', 'private', 'diagnostic-files.generated')
register('shared', 'server', 'public', 'transaction-runner storage-errors pdfjs')
register(
  'project',
  'src/domain',
  'public',
  `
  project-road-geometry figure-dimensions road-layout-readiness model project-schema project-codec import create-scheme edit-details edit-history edit-placements edit-road-nodes
  local-projects similar-project recovery placement-workspace placement-groups taper-cones placement-labels post-distance
  road-automation road-layout road-node-draft road-object-link-draft road-notes
  tee-proposals junction-warning-proposals template-rebuild template-profile work-conditions
  link-pu66 decision-evidence template-placements title-block normative-defaults settlement-suggestion sign-images
`,
)
register(
  'project',
  'src/domain',
  'private',
  `
  project-values migrate-title-block detach-road-node legacy-road-layout legacy-v1 migrate-road-layout
  road-automation-layout road-automation-state road-calculation-state speed-evidence-input
`,
)
register(
  'project',
  'src/application',
  'public',
  'project-document project-opening project-template-edit project-revisions recovery-contract recovery-session sign-pinning',
)
register('sheet', 'src/domain', 'public', 'sheet')
register(
  'sheet',
  'src/domain',
  'private',
  'branch-post-geometry sheet-text draft-sheet sheet-drawing sheet-nodes road-sheet',
)
register('sheet', 'src/application', 'public', 'road-sheet-plan')
register('review', 'src/application', 'public', 'review-report')
register('review', 'src/domain', 'public', 'review-marks')
register(
  'review',
  'src/domain',
  'private',
  'review-scheme release-readiness review-project-fields review-regulator-distance pdd-review post-checks',
)
register(
  'normative',
  'src/domain',
  'public',
  `
  normative-documents normative-parameters normative-rules parameter-state parameter-confirmation parameter-suggestions work-conditions-schema
  document-identification document-text
  pdd-identification pdd-speed rail-regulation regulation-advice work-traffic taper-suggestion
  decision-evidence-schema registry
`,
)
register('normative', 'src/domain', 'public', 'regulation-thresholds')
register(
  'pu66',
  'src/domain',
  'public',
  'pu66-snapshot pu66-search pu66-lifecycle pu66-review pu66-norms pu66-sheet-fields',
)
register('signs', 'src/domain', 'public', 'sign-code')
register('pu66', 'server', 'public', 'pu66 pu66-lifecycle pu66-web-import')
register('signs', 'server', 'public', 'signs sign-pdf sign-pdf-import sign-web-import')
register('project', 'server/projects', 'public', 'storage')
register('project', 'server/projects', 'private', 'project-repository project-source-store')
register('project', 'server/recovery', 'private', 'recovery-repository')
register('normative', 'server/documents', 'public', 'errors storage')
register(
  'normative',
  'server/documents',
  'private',
  'delete-normative-document document-text-repository normative-document-repository normative-document-service',
)
register('normative', 'server/parameters', 'private', 'confirmation-repository')
register('pu66', 'server/pu66', 'public', 'errors storage')
register(
  'pu66',
  'server/pu66',
  'private',
  'import-repository import-service key-resolver lifecycle-repository lifecycle-service repository verification-repository',
)
register('signs', 'server/signs', 'private', 'catalog-repository document-references')

register('signs', 'server/signs', 'public', 'storage import-commands')

const protectedDirectories =
  /^(?:src\/(?:domain|application|shared)\/|server\/(?:projects|recovery|documents|parameters|pu66|signs)\/)/
export function capabilityFile(path: string) {
  if (path.startsWith('src/domain/formats/frozen/'))
    return { owner: 'project', public: false } as const
  return files.get(path)
}
export function capabilityInventoryProblems(sources: ReadonlyMap<string, unknown>) {
  return [
    ...[...sources.keys()]
      .filter((path) => protectedDirectories.test(path) && !capabilityFile(path))
      .map((path) => `${path}: missing capability owner`),
    ...[...files.keys()]
      .filter((path) => !sources.has(path))
      .map((path) => `${path}: capability policy names a missing file`),
  ]
}

/** Permitted directions between owners. Adapters may consume public entry points. */
export const dependencies: Record<Capability, readonly Capability[]> = {
  shared: [],
  normative: ['shared'],
  signs: ['normative', 'shared'],
  pu66: ['normative', 'shared'],
  project: ['normative', 'pu66', 'signs', 'shared'],
  sheet: ['project', 'normative', 'pu66', 'signs', 'shared'],
  review: ['project', 'normative', 'pu66', 'signs', 'shared'],
}
