import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { importSchemeJson } from '../import'
import { differentCrossing, similarProjectSettings } from '../similar-project'

describe('starting a similar project', () => {
  it('only carries a manually specified front across crossings', () => {
    const { scheme } = importSchemeJson(
      readFileSync('tests/fixtures/legacy-b34-manual.json', 'utf8'),
    )
    scheme.parameters.frontFromPu66 = false
    expect(similarProjectSettings(scheme).frontMetres).toBe('18')
    scheme.parameters.frontFromPu66 = true
    expect(similarProjectSettings(scheme).frontMetres).toBe('')
  })

  it('recognises the original crossing even for a historical station key', () => {
    const station = 'ст.Учебная:53:2'
    expect(differentCrossing(station, station + ':к905')).toBe(false)
    expect(differentCrossing(station, 'ст.Учебная:53:20:к906')).toBe(true)
    expect(differentCrossing(station + ':к905', station + ':к905')).toBe(false)
    expect(differentCrossing(station + ':к905', station + ':к906')).toBe(true)
  })
})
