import { watch } from 'vue'
import { brightnessModes, palettes, textSizes, type useAppearanceStore } from '../stores/appearance'
import { editorStages } from '../presentation/editor-navigation'

/** Separate keys let another window change its stage without overwriting the palette. */
export function bindAppearance(store: ReturnType<typeof useAppearanceStore>) {
  const keys = {
    palette: 'tod.palette',
    brightness: 'tod.brightness',
    textSize: 'tod.text-size',
    lastStage: 'tod.last-stage',
  }
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const systemChanged = () => {
    store.systemDark = media.matches
  }
  systemChanged()
  media.addEventListener('change', systemChanged)

  function bind<K extends keyof typeof keys>(
    field: K,
    options: readonly (typeof store)[K][],
    fallback: (typeof store)[K],
  ) {
    let reading = false
    function read() {
      try {
        const value = localStorage.getItem(keys[field])
        reading = true
        store[field] = options.find((option) => option === value) ?? fallback
      } catch {
        /* An unavailable browser store still permits changes in this window. */
      } finally {
        reading = false
      }
    }
    read()
    const stop = watch(
      () => store[field],
      (value) => {
        if (reading) return
        try {
          localStorage.setItem(keys[field], value)
        } catch {
          /* Keep the in-memory preference. */
        }
      },
      { flush: 'sync' },
    )
    const changed = (event: StorageEvent) => {
      if (event.key === keys[field] || event.key === null) read()
    }
    window.addEventListener('storage', changed)
    return () => {
      stop()
      window.removeEventListener('storage', changed)
    }
  }
  const stops = [
    bind('palette', palettes, 'forest'),
    bind('brightness', brightnessModes, 'system'),
    bind('textSize', textSizes, '100'),
    watch(
      () => store.textSize,
      (size) => {
        document.documentElement.dataset.textSize = size
      },
      { immediate: true, flush: 'sync' },
    ),
    bind('lastStage', editorStages, 'source'),
    watch(
      () => store.theme,
      (theme) => {
        document.documentElement.dataset.theme = theme
      },
      { immediate: true, flush: 'sync' },
    ),
  ]
  return () => {
    for (const stop of stops) stop()
    media.removeEventListener('change', systemChanged)
  }
}
