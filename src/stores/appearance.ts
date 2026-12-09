import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { editorStages } from '../presentation/editor-navigation'

export const palettes = ['forest', 'violet'] as const
export const brightnessModes = ['system', 'light', 'dark'] as const
export const textSizes = ['100', '115', '125'] as const
export type Stage = (typeof editorStages)[number]

export const useAppearanceStore = defineStore('appearance', () => {
  const palette = ref<(typeof palettes)[number]>('forest')
  const brightness = ref<(typeof brightnessModes)[number]>('system')
  const textSize = ref<(typeof textSizes)[number]>('100')
  const systemDark = ref(false)
  const lastStage = ref<Stage>('source')
  const theme = computed(() => {
    const dark = brightness.value === 'system' ? systemDark.value : brightness.value === 'dark'
    return `${palette.value}-${dark ? 'dark' : 'light'}`
  })
  return { palette, brightness, textSize, systemDark, lastStage, theme }
})
