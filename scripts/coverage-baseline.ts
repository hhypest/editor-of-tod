/** Covered/total pairs from Linux CI on Node 24, before adding the gate. */
export const baselineSha = 'dfdaf02b4ea23d5110b3f116fc345a494f37da6e'
type Counts = readonly [covered: number, total: number]
export const coverageBaseline: Readonly<Record<string, { lines: Counts; branches: Counts }>> = {
  'src/domain/import.ts': { lines: [150, 153], branches: [190, 212] },
  // #256 moved the model gate to the current validator and the version registry.
  'src/domain/project-values.ts': { lines: [32, 32], branches: [0, 0] },
  'src/domain/project-codec.ts': { lines: [133, 136], branches: [135, 137] },
  'src/domain/project-schema.ts': { lines: [133, 136], branches: [135, 137] },
  'src/domain/review-scheme.ts': { lines: [113, 113], branches: [143, 155] },
  'src/domain/review-project-fields.ts': { lines: [15, 15], branches: [6, 6] },
  'src/domain/review-regulator-distance.ts': { lines: [55, 59], branches: [45, 50] },
  'src/domain/review-marks.ts': { lines: [23, 23], branches: [23, 23] },
  'src/application/review-report.ts': { lines: [11, 11], branches: [4, 4] },
  'src/domain/road-automation.ts': { lines: [207, 224], branches: [273, 309] },
  'src/domain/sheet-drawing.ts': { lines: [285, 286], branches: [257, 270] },
  'src/application/project-revisions.ts': { lines: [15, 15], branches: [17, 17] },
  // 17/18 on baselineSha. Retain the pre-A5 18/18 by testing removal of an unknown copy.
  'src/application/recovery-session.ts': { lines: [31, 36], branches: [18, 18] },
}
