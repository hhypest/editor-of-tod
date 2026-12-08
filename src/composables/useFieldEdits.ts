import { ref } from 'vue'
import type { Scheme } from '../domain/model'

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Reapply just the changes made during one field edit to the current document draft. */
function overlay(before: unknown, after: unknown, base: unknown): unknown {
  if (equal(before, after)) return base
  if (
    Array.isArray(before) &&
    Array.isArray(after) &&
    Array.isArray(base) &&
    before.length === after.length &&
    after.length === base.length
  )
    return after.map((item, index) => overlay(before[index], item, base[index]))
  if (record(before) && record(after) && record(base)) {
    const result = { ...base }
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!(key in after)) delete result[key]
      else if (!equal(before[key], after[key]))
        result[key] = overlay(before[key], after[key], base[key])
    }
    return result
  }
  return after
}

export function useFieldEdits<T extends object>(options: {
  read: () => T | null
  base: () => T | null
  scheme: () => Scheme
  validate: (draft: T) => Scheme
  commit: (scheme: Scheme) => void
  pending: (pending: boolean, blocked: boolean) => void
}) {
  const message = ref('')
  const field = ref('')
  let before: T | null = null
  let remainder: { applied: T; draft: T } | null = null

  function remember() {
    const draft = options.read()
    before = draft && copy(draft)
  }
  function report(cause: unknown, target?: EventTarget | null) {
    const key = target instanceof HTMLElement ? target.dataset.field : ''
    const text = cause instanceof Error ? cause.message : 'Проверьте значение поля.'
    field.value =
      cause instanceof Error && 'field' in cause && typeof cause.field === 'string' && cause.field
        ? cause.field
        : text === message.value && field.value
          ? field.value
          : key || ''
    message.value = text
  }
  function clear() {
    message.value = ''
    field.value = ''
  }
  function preview(event?: Event) {
    const draft = options.read()
    if (!draft) return
    try {
      options.validate(draft)
      clear()
      options.pending(true, false)
    } catch (cause) {
      report(cause, event?.target)
      options.pending(true, true)
    }
  }
  function finish(event?: Event, partial = true) {
    const draft = options.read()
    if (!draft) return
    const base = options.base()
    if (base && equal(base, draft)) {
      clear()
      options.pending(false, false)
      return
    }
    let updated: Scheme
    try {
      updated = options.validate(draft)
      clear()
    } catch (cause) {
      report(cause, event?.target)
      options.pending(true, true)
      // A bad value in another field must survive a successful independent edit.
      if (!partial || !base || !before) return
      const single = overlay(before, draft, base) as T
      if (equal(single, base)) return
      try {
        updated = options.validate(single)
      } catch {
        return
      }
      if (equal(updated, options.scheme())) return
      remainder = { applied: single, draft: copy(draft) }
    }
    if (!remainder) options.pending(false, false)
    if (!equal(updated, options.scheme())) options.commit(updated)
    remember()
  }
  function refresh(base: T | null): T | null {
    if (remainder && base) {
      const draft = overlay(remainder.applied, remainder.draft, base) as T
      remainder = null
      before = copy(draft)
      options.pending(true, true)
      return draft
    }
    clear()
    before = base && copy(base)
    options.pending(false, false)
    return base
  }
  return { message, field, remember, clear, preview, finish, refresh }
}

export function finishTextField(event: KeyboardEvent): void {
  if (
    event.isComposing ||
    !(event.target instanceof HTMLInputElement) ||
    !['tel', 'text'].includes(event.target.type)
  )
    return
  event.preventDefault()
  event.target.blur()
}

export function textControl(event: Event): boolean {
  return (
    event.target instanceof HTMLTextAreaElement ||
    (event.target instanceof HTMLInputElement && ['text', 'tel'].includes(event.target.type))
  )
}
