import { ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import raw from '../../../tests/fixtures/manual-v1.json?raw'
import { importSchemeJson } from '../../domain/import'
import { createSchemeDetailsDraft } from '../../domain/edit-details'
import { createPlacementDraft } from '../../domain/edit-placements'
import { useEditorDraftState } from '../useEditorDraftState'
import { useProjectSessionUiStore } from '../../stores/project-session-ui'
import { useProjectDocument } from '../useProjectDocument'
import { useRecoveryActions } from '../useRecoveryActions'

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => {
  setActivePinia(undefined)
  vi.unstubAllGlobals()
})

it.each(['current', 'edited'])(
  'delivers a claimed copy only to an unchanged editor (%s)',
  async (delivery) => {
    vi.stubGlobal('window', { confirm: vi.fn(() => true) })
    const scheme = importSchemeJson(raw).scheme
    const detailsDraft = createSchemeDetailsDraft(scheme)
    detailsDraft.parameters.locationText = 'Неприменённый ввод'
    const placementDraft = createPlacementDraft(scheme.placements[0]!)
    const record = {
      sessionId: crypto.randomUUID(),
      scheme,
      baseRevision: 4,
      detailsDraft,
      placementDraft,
      fileName: 'учебная-копия.json',
      version: 3,
      updatedAt: '2030-01-01T00:00:00Z',
    }
    const {
      scheme: _scheme,
      detailsDraft: _details,
      placementDraft: _placement,
      ...summary
    } = record
    void _scheme
    void _details
    void _placement
    const drafts = useEditorDraftState()
    const projectDocument = useProjectDocument()
    const localBusy = ref(false)
    const localNotice = ref('')
    const onProjectOpened = vi.fn(() => {
      expect(projectDocument.imported.value!.scheme).toBe(scheme)
      expect(drafts.recoverySeed.value).toBeNull()
    })
    const beginSession = vi.fn()
    let edit = 1
    const release = vi.fn()
    const claim = vi.fn(async () => {
      if (delivery === 'edited') edit++
      return record
    })
    const actions = useRecoveryActions(
      {
        projectDocument,
        drafts,
        cursor: () => ({ session: 1, edit }),
        runLocal: useProjectSessionUiStore().runLocal,
        loading: ref(false),
        localBusy,
        localError: ref(''),
        localNotice,
        hasUnsavedWork: ref(false),
        beginSession,
        onProjectOpened,
        showLocalError: vi.fn(),
      },
      {
        recoveryCopies: ref([{ ...summary, referenceId: 'Учебный', active: false }]),
        activeRecoveryId: ref('current'),
        flush: vi.fn(async () => true),
        claim,
        release,
        remove: vi.fn(),
        refresh: vi.fn(),
      },
    )
    await actions.openRecovery(record.sessionId)
    expect(claim).toHaveBeenCalledWith(record.sessionId, 3)
    if (delivery === 'edited') {
      expect(beginSession).not.toHaveBeenCalled()
      expect(onProjectOpened).not.toHaveBeenCalled()
      expect(release).toHaveBeenCalledWith(record.sessionId)
      expect(drafts.recoverySeed.value).toBeNull()
      return
    }
    expect(release).not.toHaveBeenCalled()
    expect(beginSession).toHaveBeenCalledWith(record.sessionId)
    expect(onProjectOpened).toHaveBeenCalledTimes(1)
    expect(projectDocument.localRevision.value).toBe(4)
    expect(projectDocument.modifiedSinceLocalSave.value).toBe(true)
    expect(drafts.pendingDetails.value).toBe(detailsDraft)
    expect(drafts.pendingPlacement.value).toBe(placementDraft)
    expect(drafts.recoverySeed.value).toEqual({ details: detailsDraft, placement: placementDraft })
    expect(localBusy.value).toBe(false)
    expect(localNotice.value).toContain('Рабочая копия восстановлена')
  },
)
