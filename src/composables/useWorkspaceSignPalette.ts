import { computed, ref, watch, type Ref } from 'vue'
import { createPlacementDraft, savePlacement } from '../domain/edit-placements'
import type { Scheme } from '../domain/model'
import type { SignSummary } from '../services/local-signs'
import { checkPlacementSigns } from '../presentation/placement-signs'

export function useWorkspaceSignPalette(
  props: Readonly<{ scheme: Scheme; locked: boolean; selectedId: number | null }>,
  signs: Ref<SignSummary[]>,
  apply: (scheme: Scheme) => void,
) {
  const posts = computed(() => props.scheme.placements.filter((item) => item.kind === 'sign-post'))
  const target = computed(() => posts.value.find((post) => post.id === props.selectedId))
  const activeCodes = computed(() => new Set(signs.value.map((sign) => sign.code)))
  const dragging = ref<string | null>(null)
  const hovered = ref<number | null>(null)
  const notice = ref('')
  function setDrag(code: string | null) {
    dragging.value = code
    hovered.value = null
  }
  watch([() => props.scheme, () => props.locked, signs], () => setDrag(null), { flush: 'sync' })
  watch(
    () => props.scheme.id,
    () => {
      notice.value = ''
    },
  )

  function add(code: string, id = target.value?.id) {
    if (props.locked || !activeCodes.value.has(code)) return
    const post = posts.value.find((item) => item.id === id)
    if (!post) {
      notice.value = 'Сначала выберите стойку для добавления знака.'
      return
    }
    const draft = createPlacementDraft(post, props.scheme.roadLayout)
    if (draft.kind !== 'sign-post') return
    draft.signCodes = [...post.signIds, code].join(', ')
    try {
      checkPlacementSigns(draft, activeCodes.value)
      apply(savePlacement(props.scheme, draft, 'field'))
      notice.value = 'Знак ' + code + ' добавлен на стойку № ' + id + '.'
    } catch (error) {
      notice.value = error instanceof Error ? error.message : 'Не удалось добавить знак.'
    }
  }
  function over(event: DragEvent, placement: Scheme['placements'][number]) {
    if (props.locked || !dragging.value || placement.kind !== 'sign-post' || !event.dataTransfer)
      return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    hovered.value = placement.id
  }
  function drop(event: DragEvent, placement: Scheme['placements'][number]) {
    const code = dragging.value
    setDrag(null)
    if (
      !code ||
      placement.kind !== 'sign-post' ||
      event.dataTransfer?.getData('application/x-tod-sign') !== code
    )
      return
    event.preventDefault()
    add(code, placement.id)
  }
  return { posts, target, hovered, notice, setDrag, add, over, drop }
}
