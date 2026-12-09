import { nextTick, onMounted, onUnmounted, ref, type Ref } from 'vue'
import type { Scheme } from '../domain/model'

type OutputState = {
  scheme: Scheme
  previewOnly: boolean
  pending: boolean
  release: boolean
  blockers: readonly string[]
  missingSigns: readonly string[]
  rulesError: boolean
  pu66Unchecked: boolean
}
type OutputCommands = {
  refresh: (release: boolean) => Promise<void>
  imageFailed: (code: string) => void
  print: () => void
  pngFileName: () => string
  renderPng: (paper: SVGSVGElement) => Promise<Blob>
  download: (blob: Blob, name: string) => void
}

export function useSheetOutput(
  host: Readonly<Ref<HTMLElement | null>>,
  paper: Readonly<Ref<SVGSVGElement | null>>,
  releaseConfirmed: Ref<boolean>,
  state: Readonly<Ref<OutputState>>,
  commands: OutputCommands,
) {
  const printError = ref('')
  const exporting = ref(false)
  let printPermit: { scheme: Scheme; release: boolean } | null = null
  function beforePrint(): void {
    if (state.value.previewOnly) return
    const permitted =
      printPermit?.scheme === state.value.scheme &&
      printPermit.release === state.value.release &&
      !state.value.blockers.length
    printPermit = null
    // beforeprint cannot await a network check or Vue's render queue.
    // Change the print guard synchronously; native draft printing remains available.
    host.value?.classList.toggle('native-print-blocked', releaseConfirmed.value && !permitted)
  }
  function afterPrint(): void {
    printPermit = null
    host.value?.classList.remove('native-print-blocked')
  }
  onMounted(() => {
    window.addEventListener('beforeprint', beforePrint)
    window.addEventListener('afterprint', afterPrint)
  })
  onUnmounted(() => {
    window.removeEventListener('beforeprint', beforePrint)
    window.removeEventListener('afterprint', afterPrint)
  })
  /** PNG знаков загружаются заранее: лист не должен уйти в печать или файл с пустыми местами. */
  async function prepareSheet(): Promise<boolean> {
    printError.value = ''
    const requestedRelease = releaseConfirmed.value
    const openScheme = state.value.scheme
    await commands.refresh(requestedRelease)
    await nextTick()
    if (state.value.scheme !== openScheme) {
      printError.value = 'Проект изменился во время проверки. Повторите подготовку листа.'
      return false
    }
    if (requestedRelease && !state.value.release) {
      releaseConfirmed.value = false
      printError.value = state.value.pu66Unchecked
        ? 'Статус карточки изменился или недоступен. Проверьте замечания перед выпуском.'
        : 'Условия выпуска изменились. Проверьте замечания перед выпуском.'
      return false
    }
    if (requestedRelease && state.value.rulesError) {
      releaseConfirmed.value = false
      printError.value =
        'Не удалось повторно проверить нормативные параметры. Повторите выпуск после восстановления доступа.'
      return false
    }
    if (state.value.blockers.length) {
      printError.value = state.value.blockers[0]!
      return false
    }
    const schemeAtStart = state.value.scheme
    await nextTick()
    if (!paper.value) return false
    const images = [
      ...paper.value.querySelectorAll<SVGImageElement>(
        'image[data-sign-code], image[data-sign-base]',
      ),
    ]
    await Promise.all(
      images.map(async (image) => {
        const probe = new Image()
        probe.src = image.href.baseVal
        try {
          await probe.decode()
        } catch {
          commands.imageFailed(image.dataset.signCode ?? image.dataset.signBase ?? '')
        }
      }),
    )
    await nextTick()
    if (state.value.blockers.length) {
      printError.value = state.value.blockers[0]!
      return false
    }
    if (state.value.missingSigns.length) {
      printError.value = `Не удалось загрузить PNG: ${state.value.missingSigns.join(', ')}.`
      return false
    }
    if (
      state.value.scheme !== schemeAtStart ||
      state.value.pending ||
      requestedRelease !== state.value.release
    ) {
      printError.value = 'Проект изменился во время подготовки. Проверьте лист и повторите.'
      return false
    }
    return true
  }

  async function printDraft(): Promise<void> {
    if (await prepareSheet()) {
      printPermit = { scheme: state.value.scheme, release: state.value.release }
      try {
        commands.print()
      } finally {
        printPermit = null
      }
    }
  }

  async function exportPng(): Promise<void> {
    if (exporting.value) return
    exporting.value = true
    try {
      if (!(await prepareSheet()) || !paper.value) return
      // Имя и режим фиксируются вместе со снимком листа: смена отметки или правка проекта во время
      // выгрузки отменяет её, чтобы файл не получил имя другого режима.
      const schemeAtStart = state.value.scheme
      const releaseAtStart = state.value.release
      const name = commands.pngFileName()
      const blob = await commands.renderPng(paper.value)
      if (
        state.value.scheme !== schemeAtStart ||
        state.value.release !== releaseAtStart ||
        state.value.pending ||
        state.value.blockers.length
      ) {
        printError.value = 'Лист изменился во время выгрузки PNG. Проверьте его и повторите.'
        return
      }
      commands.download(blob, name)
    } catch (cause) {
      printError.value = cause instanceof Error ? cause.message : 'Не удалось сформировать PNG.'
    } finally {
      exporting.value = false
    }
  }

  return { printDraft, exportPng, exporting, printError }
}
