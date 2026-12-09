import { parameterDefinitions } from '../domain/normative-parameters'
import type { ParameterState } from '../domain/parameter-state'

export interface SetupReadiness {
  confirmed: number
  total: number
}

export interface FirstRunStatus {
  cards: number
  signs: number
  parameters: SetupReadiness
  parametersError: string
  pdd: SetupReadiness
}

export function ready(readiness: SetupReadiness): boolean {
  return readiness.total > 0 && readiness.confirmed === readiness.total
}

export function firstRunStatus(
  registry: { cards: number; signs: number },
  states: readonly ParameterState[],
  error: string,
): FirstRunStatus {
  const confirmed = new Set(
    states.filter((state) => state.status.kind === 'confirmed').map((state) => state.id),
  )
  const readiness = (definitions: typeof parameterDefinitions) => ({
    confirmed: definitions.filter((definition) => confirmed.has(definition.id)).length,
    total: definitions.length,
  })
  return {
    cards: registry.cards,
    signs: registry.signs,
    parameters: readiness(parameterDefinitions),
    parametersError: error,
    pdd: readiness(
      parameterDefinitions.filter(
        (definition) =>
          'documentCode' in definition.source && definition.source.documentCode === 'ПДД',
      ),
    ),
  }
}

export function setupComplete(status: FirstRunStatus): boolean {
  return (
    status.signs > 0 &&
    status.cards > 0 &&
    !status.parametersError &&
    ready(status.parameters) &&
    ready(status.pdd)
  )
}
