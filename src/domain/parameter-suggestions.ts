import type { ParameterDefinition } from './normative-parameters.ts'
import type { ParameterValue } from './parameter-state.ts'
import { normalizeQuote } from './document-text.ts'

/**
 * Значение, предложенное по тексту пункта: число по выражению параметра или строки таблицы.
 * null — в тексте значение не найдено, его вводит составитель.
 */
export function suggestValue(
  definition: ParameterDefinition,
  quote: { text: string; rows?: readonly string[] } | null,
): ParameterValue | null {
  if (!quote) return null
  if (definition.type === 'number') {
    if (!definition.pattern) return null
    const match = definition.pattern.exec(normalizeQuote(quote.text))
    return match ? Number(match[1]) : null
  }
  if (!definition.rowPattern || !quote.rows) return null
  const rows = quote.rows.flatMap((row) => {
    const match = definition.rowPattern!.exec(row.trim())
    return match ? [[match[1]!, match[2]!] as const] : []
  })
  return rows.length ? Object.fromEntries(rows) : null
}

/**
 * Фрагмент пункта, относящийся к параметру: предложение со значением. По нему сравниваются
 * редакции, чтобы правка соседних предложений пункта не требовала повторного подтверждения.
 */
export function relevantFragment(definition: ParameterDefinition, text: string): string {
  const normalized = normalizeQuote(text)
  if (definition.type !== 'number' || !definition.pattern) return normalized
  const match = definition.pattern.exec(normalized)
  if (!match) return normalized
  const before = normalized.lastIndexOf('. ', match.index)
  const after = normalized.indexOf('. ', match.index + match[0].length)
  return normalized.slice(before < 0 ? 0 : before + 2, after < 0 ? undefined : after + 1).trim()
}
