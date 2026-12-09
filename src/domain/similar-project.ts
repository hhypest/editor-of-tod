import type { Scheme } from './model'

/** Only work inputs that can be reviewed in the creation wizard travel between crossings. */
export function similarProjectSettings(scheme: Scheme) {
  const { parameters } = scheme
  const zone = parameters.workZones[scheme.template.code]
  return {
    referenceId: scheme.crossing.referenceId,
    frontMetres: parameters.frontFromPu66 ? '' : String(zone?.workMetres ?? ''),
    taperMetres: String(zone?.taperMetres ?? ''),
    bufferMetres: String(zone?.bufferMetres ?? ''),
    yellowTemporarySigns: parameters.yellowTemporarySigns,
    kind: parameters.workConditions.kind,
    durationHours: String(parameters.workConditions.durationHours ?? ''),
    daylight: parameters.workConditions.daylight,
  }
}
export type SimilarProjectSettings = ReturnType<typeof similarProjectSettings>

export function differentCrossing(source: string, candidate: string) {
  // Before SQLite v9 a station key omitted the card number.
  return candidate !== source && !(source.startsWith('ст.') && candidate.startsWith(source + ':к'))
}
