import { createRenderer, defineComponent, nextTick, type App } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { useProjectSessionUiStore } from '../../stores/project-session-ui'
import { useProjectDocumentStore } from '../../stores/project-document'
import { createSchemeDetailsDraft } from '../../domain/edit-details'
import { newRoadNodeDraft } from '../../domain/edit-road-nodes'
import { useProjectDocument } from '../useProjectDocument'
import { createRecoveryRepository } from '../../services/local-projects'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Scheme } from '../../domain/model'
import type { ProjectRecord } from '../../domain/local-projects'
import type { RecoveryWrite } from '../../domain/recovery'
import raw from '../../../tests/fixtures/manual-v1.json?raw'
import { LocalApiError } from '../../services/api-error'
import { useProjectSession } from '../useProjectSession'

// The public surface was captured before the final extraction, including compatibility aliases.
const publicSessionKeys = [
  'activeRecoveryId',
  'buildDraftTemplate',
  'createProject',
  'detailsDirty',
  'discardRecovery',
  'editorDirty',
  'errorMessage',
  'exportCurrentProject',
  'exportOriginalProject',
  'hasUnsavedWork',
  'history',
  'imported',
  'loading',
  'localBusy',
  'localError',
  'localNotice',
  'localRevision',
  'modifiedSinceLocalSave',
  'onDetailsApplied',
  'onFileSelected',
  'onProjectApplied',
  'onPu66Linked',
  'openLocal',
  'openRecovery',
  'pendingDetails',
  'pendingPlacement',
  'pinCurrentSigns',
  'placementDirty',
  'projectsRefreshKey',
  'recoveryCopies',
  'recoverySeed',
  'recoveryStatus',
  'restoreLocal',
  'saveAsNew',
  'saveLocally',
  'saveOriginal',
  'saveV5',
  'selectedFileName',
  'selectedPlacementId',
  'signPinMessage',
  'stepBack',
  'stepForward',
  'templateError',
  'templateMessage',
]

const local = vi.hoisted(() => ({
  saveLocalProject: vi.fn<(scheme: Scheme, revision: number) => Promise<ProjectRecord>>(),
  restoreLocalRevision:
    vi.fn<(id: string, source: number, revision: number) => Promise<ProjectRecord>>(),
  getLocalProject: vi.fn<(id: string) => Promise<ProjectRecord>>(),
  listRecoveryDrafts: vi.fn(async () => []),
  saveRecoveryDraft: vi.fn<
    (_input: RecoveryWrite, _source?: string) => Promise<{ version: number }>
  >(async () => ({ version: 1 })),
  deleteRecoveryDraft: vi.fn<() => Promise<void>>(async () => undefined),
  heartbeat: vi.fn(async () => undefined),
  releaseOnExit: vi.fn(),
}))
vi.mock('../../services/local-projects', () => ({
  ...local,
  createRecoveryRepository: vi.fn(() => ({
    save: local.saveRecoveryDraft,
    remove: local.deleteRecoveryDraft,
    claim: vi.fn(),
    heartbeat: local.heartbeat,
    release: vi.fn(async () => undefined),
    releaseOnExit: local.releaseOnExit,
  })),
}))
vi.mock('../useNormativeRules', async () => {
  const { ref } = await import('vue')
  const { PROTOTYPE_RULES } = await import('../../domain/normative-parameters')
  return { useNormativeRules: () => ({ rules: ref(PROTOTYPE_RULES) }) }
})
vi.mock('../../services/diagnostics', () => ({ reportError: vi.fn() }))

// Настоящий lifecycle Vue с минимальным host: проверяем сессию без зависимости от браузерного DOM.
type Host = { children: Host[] }
const renderer = createRenderer<Host, Host>({
  createElement: () => ({ children: [] }),
  createText: () => ({ children: [] }),
  createComment: () => ({ children: [] }),
  insert: (node, parent) => parent.children.push(node),
  remove: () => undefined,
  setText: () => undefined,
  setElementText: () => undefined,
  patchProp: () => undefined,
  parentNode: () => null,
  nextSibling: () => null,
})
let unmount: () => void
beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  local.saveRecoveryDraft.mockResolvedValue({ version: 1 })
  local.heartbeat.mockResolvedValue(undefined)
  local.deleteRecoveryDraft.mockResolvedValue(undefined)
  local.saveLocalProject.mockReset()
  local.restoreLocalRevision.mockReset()
  local.getLocalProject.mockReset()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { setTimeout, confirm: vi.fn(() => true) }),
  )
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      body: { append: vi.fn() },
      createElement: () => ({ click: vi.fn(), remove: vi.fn() }),
    }),
  )
})
afterEach(() => {
  unmount?.()
  setActivePinia(undefined)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('preserves the public ProjectSession surface and semantic export aliases', async () => {
  const session = await openEditedSession()
  expect(Object.keys(session).sort()).toEqual(publicSessionKeys)
  expect(session.saveV5).toBe(session.exportCurrentProject)
  expect(session.saveOriginal).toBe(session.exportOriginalProject)
})

it('shares save feedback and recovery with another reader without new lifecycle or requests', async () => {
  const listeners = vi.spyOn(window, 'addEventListener')
  const removed = vi.spyOn(window, 'removeEventListener')
  let ownerApp!: App
  const session = await openEditedSession((app) => {
    ownerApp = app
  })
  const timers = vi.getTimerCount()
  const listenerCount = listeners.mock.calls.length
  const listCount = local.listRecoveryDrafts.mock.calls.length
  const reader = ownerApp.runWithContext(() => storeToRefs(useProjectSessionUiStore()))
  const another = ownerApp.runWithContext(() => storeToRefs(useProjectSessionUiStore()))
  const recoveryId = reader.activeRecoveryId.value
  expect(reader.recoveryStatus.value).toBe('saved')
  expect(reader.activeRecoveryId.value).toBe(session.activeRecoveryId.value)
  expect(vi.getTimerCount()).toBe(timers)
  expect(listeners).toHaveBeenCalledTimes(listenerCount)
  expect(local.listRecoveryDrafts).toHaveBeenCalledTimes(listCount)
  expect(createRecoveryRepository).toHaveBeenCalledTimes(1)

  const response = deferred<ProjectRecord>()
  local.saveLocalProject.mockReturnValueOnce(response.promise)
  const saving = session.saveLocally()
  expect(reader.localBusy.value).toBe(true)
  expect(another.localBusy.value).toBe(true)
  const other = useProjectSessionUiStore(createPinia())
  setActivePinia(createPinia())
  response.resolve(record(session.imported.value!.scheme))
  await saving
  expect(reader.localBusy.value).toBe(false)
  expect(reader.localNotice.value).toBe(session.localNotice.value)
  expect(reader.localNotice.value).not.toBe('')
  expect(reader.projectsRefreshKey.value).toBe(1)
  expect(reader.activeRecoveryId.value).toBe(recoveryId)
  expect(other.localNotice).toBe('')
  expect(other.projectsRefreshKey).toBe(0)
  expect(other.activeRecoveryId).toBe('')
  unmount()
  expect(removed.mock.calls.map(([name]) => name)).toEqual([
    'beforeunload',
    'pagehide',
    'pageshow',
    'focus',
    'online',
  ])
  expect(vi.getTimerCount()).toBe(0)
})

async function openEditedSession(onSessionCreated?: (app: App) => void) {
  let session!: ReturnType<typeof useProjectSession>
  const app = renderer.createApp(
    defineComponent({
      setup() {
        session = useProjectSession(() => undefined)
        return () => null
      },
    }),
  )
  app.use(createPinia())
  app.mount({ children: [] })
  onSessionCreated?.(app)
  unmount = () => app.unmount()
  await session.onFileSelected({
    target: {
      files: [{ name: 'synthetic.json', size: raw.length, text: async () => raw }],
      value: '',
    },
  } as unknown as Event)
  const scheme = session.imported.value!.scheme
  session.onProjectApplied({
    ...scheme,
    parameters: { ...scheme.parameters, locationText: 'Учебная правка' },
  })
  await nextTick()
  await vi.advanceTimersByTimeAsync(800)
  return session
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (cause: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const record = (scheme: Scheme, revision = 1): ProjectRecord => ({
  scheme,
  revision,
  updatedAt: new Date().toISOString(),
})

function edit(session: Awaited<ReturnType<typeof openEditedSession>>, locationText: string) {
  const scheme = session.imported.value!.scheme
  session.onProjectApplied({ ...scheme, parameters: { ...scheme.parameters, locationText } })
}

function fileSelection(name: string, text: () => Promise<string>, size = 32): Event {
  return { target: { files: [{ name, size, text }], value: '' } } as unknown as Event
}

describe('opening over a working document', () => {
  it.each(['invalid', 'oversized', 'unreadable'])(
    'retains the document, revision, undo and form input when the file is %s',
    async (problem) => {
      const session = await openEditedSession()
      useProjectDocumentStore().dispatch({ type: 'revision', revision: 4, modified: true })
      const before = session.imported.value!
      const history = session.history.value
      const owner = session.activeRecoveryId.value
      const draft = createSchemeDetailsDraft(before.scheme)
      draft.parameters.locationText = 'Ещё не применено'
      session.pendingDetails.value = draft
      session.detailsDirty.value = true
      const read = vi.fn(async () => {
        if (problem === 'unreadable') throw new Error('read')
        return '{'
      })
      await session.onFileSelected(
        fileSelection('bad.json', read, problem === 'oversized' ? 33 * 1024 * 1024 : 32),
      )
      expect(read).toHaveBeenCalledTimes(problem === 'oversized' ? 0 : 1)
      expect(session.errorMessage.value).not.toBe('')
      expect(session.imported.value).toBe(before)
      expect(session.history.value).toBe(history)
      expect(session.localRevision.value).toBe(4)
      expect(session.selectedFileName.value).toBe('synthetic.json')
      expect(session.activeRecoveryId.value).toBe(owner)
      expect(session.detailsDirty.value).toBe(true)
      expect(session.pendingDetails.value).toBe(draft)
    },
  )
  it.each(['success', 'error'])(
    'ignores a late file %s after a newer file opens',
    async (outcome) => {
      const session = await openEditedSession()
      const first = deferred<string>()
      const read = vi.fn(() => first.promise)
      const opening = session.onFileSelected(fileSelection('first.json', read))
      await vi.waitFor(() => expect(read).toHaveBeenCalled())
      await session.onFileSelected(fileSelection('second.json', async () => raw))
      const history = session.history.value
      if (outcome === 'success') first.resolve(raw)
      else first.reject(new Error('old read'))
      await opening
      expect(session.selectedFileName.value).toBe('second.json')
      expect(session.history.value).toBe(history)
      expect(session.errorMessage.value).toBe('')
      expect(session.loading.value).toBe(false)
    },
  )
  it.each(['success', 'error'])('ignores a late local read %s after typing', async (outcome) => {
    const session = await openEditedSession()
    const response = deferred<ProjectRecord>()
    local.getLocalProject.mockReturnValueOnce(response.promise)
    const opening = session.openLocal('next')
    await vi.waitFor(() => expect(local.getLocalProject).toHaveBeenCalled())
    const before = session.imported.value!
    const history = session.history.value
    session.detailsDirty.value = true
    if (outcome === 'success') response.resolve(record(before.scheme, 7))
    else response.reject(new Error('old read'))
    await opening
    expect(session.localRevision.value).toBeNull()
    expect(session.imported.value).toBe(before)
    expect(session.history.value).toBe(history)
    expect(session.detailsDirty.value).toBe(true)
    expect(session.localError.value).toBe('')
    expect(session.localBusy.value).toBe(false)
  })
})

describe('project revision contracts', () => {
  it('acknowledges a save without replacing the scheme or clearing undo/redo history', async () => {
    const session = await openEditedSession()
    const scheme = session.imported.value!.scheme
    const history = session.history.value
    local.saveLocalProject.mockResolvedValue(record(scheme))
    await session.saveLocally()
    expect(local.saveLocalProject).toHaveBeenCalledWith(scheme, 0)
    expect(session.imported.value!.scheme).toBe(scheme)
    expect(session.history.value).toBe(history)
    expect(session.localRevision.value).toBe(1)
    expect(session.hasUnsavedWork.value).toBe(false)
    session.stepBack()
    expect(session.imported.value!.scheme.parameters.locationText).not.toBe('Учебная правка')
    session.stepForward()
    expect(session.imported.value!.scheme).toBe(scheme)
    expect(session.hasUnsavedWork.value).toBe(true)
  })

  it('acknowledges a repeated save without adding a revision or resetting history', async () => {
    const session = await openEditedSession()
    useProjectDocumentStore().dispatch({
      type: 'revision',
      revision: 3,
      modified: session.modifiedSinceLocalSave.value,
    })
    const scheme = session.imported.value!.scheme
    const history = session.history.value
    local.saveLocalProject.mockResolvedValue(record(scheme, 3))
    await session.saveLocally()
    expect(session.localRevision.value).toBe(3)
    expect(session.localError.value).toBe('')
    expect(session.hasUnsavedWork.value).toBe(false)
    expect(session.history.value).toBe(history)
  })

  it('does not save unapplied input or start a second concurrent save', async () => {
    const session = await openEditedSession()
    session.detailsDirty.value = true
    await session.saveLocally()
    expect(local.saveLocalProject).not.toHaveBeenCalled()
    session.detailsDirty.value = false
    const response = deferred<ProjectRecord>()
    local.saveLocalProject.mockReturnValue(response.promise)
    const saving = session.saveLocally()
    await session.saveLocally()
    expect(local.saveLocalProject).toHaveBeenCalledTimes(1)
    response.resolve(record(session.imported.value!.scheme))
    await saving
  })

  it('keeps newer edits and their recovery copy while advancing the saved revision', async () => {
    const session = await openEditedSession()
    const before = session.imported.value!.scheme
    const response = deferred<ProjectRecord>()
    local.saveLocalProject.mockReturnValue(response.promise)
    const saving = session.saveLocally()
    edit(session, 'Правка во время сохранения')
    const history = session.history.value
    response.resolve(record(before))
    await saving
    expect(session.imported.value!.scheme.parameters.locationText).toBe(
      'Правка во время сохранения',
    )
    expect(session.history.value).toBe(history)
    expect(session.localRevision.value).toBe(1)
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('rechecks edits at the UI boundary after the workflow has already received its response', async () => {
    const session = await openEditedSession()
    const before = session.imported.value!.scheme
    const response = deferred<ProjectRecord>()
    local.saveLocalProject.mockReturnValue(response.promise)
    const saving = session.saveLocally()
    // This callback runs after the workflow's await but before the Vue adapter's await.
    const editing = response.promise.then(() => edit(session, 'Правка между обработчиками ответа'))
    response.resolve(record(before))
    await Promise.all([saving, editing])
    expect(session.imported.value!.scheme.parameters.locationText).toBe(
      'Правка между обработчиками ответа',
    )
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('keeps the document, revision and history when restore conflicts', async () => {
    const session = await openEditedSession()
    useProjectDocumentStore().dispatch({
      type: 'revision',
      revision: 3,
      modified: session.modifiedSinceLocalSave.value,
    })
    const scheme = session.imported.value!.scheme
    const history = session.history.value
    local.restoreLocalRevision.mockRejectedValue(new Error('Запись изменилась в другом окне.'))
    await session.restoreLocal(scheme.id, 1, 3)
    expect(local.restoreLocalRevision).toHaveBeenCalledWith(scheme.id, 1, 3)
    expect(session.imported.value!.scheme).toBe(scheme)
    expect(session.history.value).toBe(history)
    expect(session.localRevision.value).toBe(3)
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('does not report recovery cleanup failure as a failed project save', async () => {
    const session = await openEditedSession()
    local.saveLocalProject.mockResolvedValue(record(session.imported.value!.scheme))
    local.deleteRecoveryDraft.mockRejectedValue(new Error('Ошибка удаления копии'))
    await session.saveLocally()
    await nextTick()
    expect(session.localRevision.value).toBe(1)
    expect(session.hasUnsavedWork.value).toBe(false)
    expect(session.localError.value).toBe('')
    expect(session.localNotice.value).toContain('Копию восстановления удалить не удалось')
  })

  it('keeps input started during a save and does not remove its recovery copy', async () => {
    const session = await openEditedSession()
    const response = deferred<ProjectRecord>()
    local.saveLocalProject.mockReturnValue(response.promise)
    const saving = session.saveLocally()
    session.detailsDirty.value = true
    response.resolve(record(session.imported.value!.scheme))
    await saving
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('does not apply a late save revision to a newly opened JSON session', async () => {
    const session = await openEditedSession()
    const response = deferred<ProjectRecord>()
    const before = session.imported.value!.scheme
    local.saveLocalProject.mockReturnValue(response.promise)
    const saving = session.saveLocally()
    // Reopening the same id is still a different editor session.
    await session.onFileSelected({
      target: {
        files: [{ name: 'other.json', size: raw.length, text: async () => JSON.stringify(before) }],
        value: '',
      },
    } as unknown as Event)
    const history = session.history.value
    response.resolve(record(before))
    await saving
    expect(session.localRevision.value).toBeNull()
    expect(session.history.value).toBe(history)
    expect(session.localNotice.value).toBe('')
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
    expect(session.projectsRefreshKey.value).toBe(1)
  })

  it.each(['restore', 'copy'] as const)(
    'ignores a late %s acknowledgement after reopening the same id',
    async (operation) => {
      const session = await openEditedSession()
      useProjectDocumentStore().dispatch({
        type: 'revision',
        revision: 3,
        modified: session.modifiedSinceLocalSave.value,
      })
      const before = session.imported.value!.scheme
      const response = deferred<ProjectRecord>()
      local.restoreLocalRevision.mockReturnValue(response.promise)
      local.saveLocalProject.mockReturnValue(response.promise)
      const pending =
        operation === 'restore' ? session.restoreLocal(before.id, 1, 3) : session.saveAsNew()
      await vi.waitFor(() =>
        expect(
          operation === 'restore' ? local.restoreLocalRevision : local.saveLocalProject,
        ).toHaveBeenCalledTimes(1),
      )
      await session.onFileSelected({
        target: {
          files: [
            { name: 'same-id.json', size: raw.length, text: async () => JSON.stringify(before) },
          ],
          value: '',
        },
      } as unknown as Event)
      const history = session.history.value
      const savedScheme =
        operation === 'restore' ? before : local.saveLocalProject.mock.calls[0]![0]
      response.resolve(record(savedScheme, operation === 'restore' ? 4 : 1))
      await pending
      expect(session.imported.value!.scheme.id).toBe(before.id)
      expect(session.localRevision.value).toBeNull()
      expect(session.history.value).toBe(history)
      expect(session.localNotice.value).toBe('')
      expect(session.projectsRefreshKey.value).toBe(1)
      expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
    },
  )

  it('keeps edits made after confirming a restore and acknowledges the new database revision', async () => {
    const session = await openEditedSession()
    useProjectDocumentStore().dispatch({
      type: 'revision',
      revision: 3,
      modified: session.modifiedSinceLocalSave.value,
    })
    const before = session.imported.value!.scheme
    const response = deferred<ProjectRecord>()
    local.restoreLocalRevision.mockReturnValue(response.promise)
    const restoring = session.restoreLocal(before.id, 1, 3)
    await vi.waitFor(() => expect(local.restoreLocalRevision).toHaveBeenCalledTimes(1))
    edit(session, 'Правка после подтверждения')
    const history = session.history.value
    response.resolve(record(before, 4))
    await restoring
    expect(session.imported.value!.scheme.parameters.locationText).toBe(
      'Правка после подтверждения',
    )
    expect(session.history.value).toBe(history)
    expect(session.localRevision.value).toBe(4)
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('preserves state on a save conflict and retries with the original expected revision', async () => {
    const session = await openEditedSession()
    useProjectDocumentStore().dispatch({
      type: 'revision',
      revision: 3,
      modified: session.modifiedSinceLocalSave.value,
    })
    const scheme = session.imported.value!.scheme
    const history = session.history.value
    local.saveLocalProject.mockRejectedValueOnce(
      new LocalApiError('revision-conflict', 'Conflict without localized text'),
    )
    await session.saveLocally()
    expect(session.imported.value!.scheme).toBe(scheme)
    expect(session.history.value).toBe(history)
    expect(session.localRevision.value).toBe(3)
    expect(session.localBusy.value).toBe(false)
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(useProjectSessionUiStore().operation).toEqual({ kind: 'conflict', command: 'save' })
    expect(session.localError.value).toContain('Ваши правки остались открытыми')
    local.saveLocalProject.mockResolvedValue(record(scheme, 4))
    await session.saveLocally()
    expect(useProjectSessionUiStore().operation).toEqual({ kind: 'idle' })
    expect(local.saveLocalProject.mock.calls.map((call) => call[1])).toEqual([3, 3])
    expect(session.localRevision.value).toBe(4)
    expect(session.localError.value).toBe('')
  })

  it.each(['placement', 'road-node'] as const)(
    'does not restore after %s input changes while the recovery snapshot is being saved',
    async (kind) => {
      let document!: ReturnType<typeof useProjectDocumentStore>
      const session = await openEditedSession((app) => {
        document = app.runWithContext(useProjectDocumentStore)
      })
      useProjectDocumentStore().dispatch({
        type: 'revision',
        revision: 3,
        modified: session.modifiedSinceLocalSave.value,
      })
      const scheme = session.imported.value!.scheme
      const response = deferred<{ version: number }>()
      local.saveRecoveryDraft.mockReturnValueOnce(response.promise)
      const restoring = session.restoreLocal(scheme.id, 1, 3)
      await vi.waitFor(() => expect(local.saveRecoveryDraft).toHaveBeenCalledTimes(2))
      if (kind === 'road-node') document.roadNodeDirty = true
      else session.placementDirty.value = true
      response.resolve({ version: 2 })
      await restoring
      expect(local.restoreLocalRevision).not.toHaveBeenCalled()
      expect(session.localNotice.value).toContain('подтвердите возврат к версии заново')
      expect(session.localBusy.value).toBe(false)
      expect(session.localRevision.value).toBe(3)
      expect(session.imported.value!.scheme).toBe(scheme)
      expect(kind === 'road-node' ? document.roadNodeDirty : session.placementDirty.value).toBe(
        true,
      )
    },
  )

  it('does not write when restore confirmation is cancelled', async () => {
    const session = await openEditedSession()
    useProjectDocumentStore().dispatch({
      type: 'revision',
      revision: 3,
      modified: session.modifiedSinceLocalSave.value,
    })
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    const history = session.history.value
    await session.restoreLocal(session.imported.value!.scheme.id, 1, 3)
    expect(local.restoreLocalRevision).not.toHaveBeenCalled()
    expect(session.history.value).toBe(history)
    expect(session.localRevision.value).toBe(3)
  })

  it('keeps an unapplied form and redo history when they change during restore', async () => {
    const session = await openEditedSession()
    useProjectDocumentStore().dispatch({
      type: 'revision',
      revision: 3,
      modified: session.modifiedSinceLocalSave.value,
    })
    const scheme = session.imported.value!.scheme
    const response = deferred<ProjectRecord>()
    local.restoreLocalRevision.mockReturnValue(response.promise)
    const restoring = session.restoreLocal(scheme.id, 1, 3)
    await vi.waitFor(() => expect(local.restoreLocalRevision).toHaveBeenCalledTimes(1))
    session.stepBack()
    session.detailsDirty.value = true
    const history = session.history.value
    response.resolve(record(scheme, 4))
    await restoring
    expect(session.detailsDirty.value).toBe(true)
    expect(session.history.value).toBe(history)
    expect(session.history.value!.future).toHaveLength(1)
    expect(session.localRevision.value).toBe(4)
    expect(session.hasUnsavedWork.value).toBe(true)
  })

  it('opens a current restored revision with a new history and preserves its old recovery snapshot', async () => {
    const session = await openEditedSession()
    useProjectDocumentStore().dispatch({
      type: 'revision',
      revision: 3,
      modified: session.modifiedSinceLocalSave.value,
    })
    const before = session.imported.value!.scheme
    const restored = {
      ...before,
      parameters: { ...before.parameters, locationText: 'Прежняя редакция' },
    }
    local.restoreLocalRevision.mockResolvedValue(record(restored, 4))
    await session.restoreLocal(before.id, 1, 3)
    expect(session.imported.value!.scheme).toBe(restored)
    expect(session.history.value!.past).toEqual([])
    expect(session.history.value!.future).toEqual([])
    expect(session.localRevision.value).toBe(4)
    expect(session.hasUnsavedWork.value).toBe(false)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('reports posts left without a distance when a revision stored before v10 is opened', async () => {
    const session = await openEditedSession()
    const before = session.imported.value!.scheme
    // Так выглядит поднятая из базы редакция v9: стойка с текстовой подписью осталась на месте.
    const upgraded: Scheme = {
      ...before,
      placements: before.placements.map((placement) =>
        placement.kind === 'sign-post'
          ? { ...placement, distance: null, distanceLabel: 'за переездом' }
          : placement,
      ),
    }
    const postId = upgraded.placements.find((placement) => placement.kind === 'sign-post')!.id
    local.getLocalProject.mockResolvedValue({ ...record(upgraded, 2), storedSchemaVersion: 9 })
    await session.openLocal(before.id)
    expect(session.imported.value!.scheme).toBe(upgraded)
    expect(session.imported.value!.warnings.join(' ')).toContain(`У стоек № ${postId}`)
    // Редакция, уже сохранённая в текущем формате, повторно не предупреждает.
    local.getLocalProject.mockResolvedValue({
      ...record(upgraded, 3),
      storedSchemaVersion: upgraded.schemaVersion,
    })
    await session.openLocal(before.id)
    expect(session.imported.value!.warnings.join(' ')).not.toContain('У стоек')
  })

  it('reports the substituted approach speed when a revision stored as v2–v4 is opened', async () => {
    const session = await openEditedSession()
    const before = session.imported.value!.scheme
    const upgraded: Scheme = {
      ...before,
      parameters: { ...before.parameters, location: 'auto', approachSpeedKmh: 60 },
    }
    local.getLocalProject.mockResolvedValue({ ...record(upgraded, 2), storedSchemaVersion: 4 })
    await session.openLocal(before.id)
    expect(session.imported.value!.warnings.join(' ')).toContain(
      'Разрешённая скорость на подходе в файле проекта прежней версии не хранилась: подставлено 60 км/ч',
    )
    // Редакции v5 и позже хранили скорость: сообщения нет.
    local.getLocalProject.mockResolvedValue({ ...record(upgraded, 3), storedSchemaVersion: 5 })
    await session.openLocal(before.id)
    expect(session.imported.value!.warnings.join(' ')).not.toContain('не хранилась')
  })

  it('rebuilds a built template on stage 2 edits and drops the notice on undo and on opening another project', async () => {
    const session = await openEditedSession()
    const opened = session.imported.value!.scheme
    session.onProjectApplied({
      ...opened,
      parameters: {
        ...opened.parameters,
        location: 'out',
        approachSpeedKmh: 90,
        regulation: { ...opened.parameters.regulation, mode: 'two', hourly: '300' },
        workConditions: {
          kind: 'short',
          durationHours: 5,
          daylight: 'day',
          regulatorsPresent: true,
          sectionMetres: null,
        },
      },
    })
    session.buildDraftTemplate()
    expect(session.templateError.value).toBe('')
    const built = session.imported.value!.scheme
    expect(built.placements.some((placement) => placement.generatedByTemplate)).toBe(true)
    session.onDetailsApplied({
      ...built,
      parameters: { ...built.parameters, location: 'in', approachSpeedKmh: 60 },
    })
    expect(session.templateMessage.value).toContain('Типовые объекты перестроены')
    expect(session.imported.value!.scheme.placements).not.toEqual(built.placements)
    session.stepBack()
    expect(session.imported.value!.scheme).toBe(built)
    expect(session.templateMessage.value).toBe('')
    session.stepForward()
    session.onDetailsApplied({
      ...session.imported.value!.scheme,
      parameters: {
        ...session.imported.value!.scheme.parameters,
        location: 'out',
        approachSpeedKmh: 90,
      },
    })
    expect(session.templateMessage.value).not.toBe('')
    local.getLocalProject.mockResolvedValue(record(built, 2))
    await session.openLocal(built.id)
    expect(session.templateMessage.value).toBe('')
    expect(session.templateError.value).toBe('')
  })

  it('does not show a late save error in a different session', async () => {
    const session = await openEditedSession()
    const response = deferred<ProjectRecord>()
    local.saveLocalProject.mockReturnValue(response.promise)
    const saving = session.saveLocally()
    await session.onFileSelected({
      target: {
        files: [{ name: 'reopened.json', size: raw.length, text: async () => raw }],
        value: '',
      },
    } as unknown as Event)
    response.reject(new Error('Запись изменилась в другом окне.'))
    await saving
    expect(session.localError.value).toBe('')
    expect(session.localRevision.value).toBeNull()
  })

  it('keeps input and pending recovery state when it starts during recovery cleanup', async () => {
    const session = await openEditedSession()
    const response = deferred<void>()
    local.saveLocalProject.mockResolvedValue(record(session.imported.value!.scheme))
    local.deleteRecoveryDraft.mockReturnValueOnce(response.promise)
    const saving = session.saveLocally()
    await vi.waitFor(() => expect(local.deleteRecoveryDraft).toHaveBeenCalledTimes(1))
    session.detailsDirty.value = true
    await nextTick()
    response.resolve(undefined)
    await saving
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(session.recoveryStatus.value).toBe('pending')
    await vi.advanceTimersByTimeAsync(800)
    expect(session.recoveryStatus.value).toBe('saved')
    expect(local.saveRecoveryDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 0 }),
      undefined,
    )
  })

  it('starts a saved copy with a new identity and resets history only on current acknowledgement', async () => {
    const session = await openEditedSession()
    const previousId = session.imported.value!.scheme.id
    const recoveryId = session.activeRecoveryId.value
    local.saveLocalProject.mockImplementation(async (scheme) => record(scheme))
    await session.saveAsNew()
    expect(session.imported.value!.scheme.id).not.toBe(previousId)
    expect(session.activeRecoveryId.value).not.toBe(recoveryId)
    expect(session.history.value!.past).toEqual([])
    expect(session.localRevision.value).toBe(1)
    expect(session.hasUnsavedWork.value).toBe(false)
    expect(local.deleteRecoveryDraft).toHaveBeenCalledTimes(1)
  })

  it('keeps newer edits when saving a separate copy', async () => {
    const session = await openEditedSession()
    const before = session.imported.value!.scheme
    const response = deferred<ProjectRecord>()
    local.saveLocalProject.mockReturnValue(response.promise)
    const saving = session.saveAsNew()
    const copy = local.saveLocalProject.mock.calls[0]![0]
    expect(copy.id).not.toBe(before.id)
    expect(local.saveLocalProject.mock.calls[0]![1]).toBe(0)
    edit(session, 'Новая правка исходного проекта')
    const history = session.history.value
    response.resolve(record(copy))
    await saving
    expect(session.imported.value!.scheme.id).toBe(before.id)
    expect(session.imported.value!.scheme.parameters.locationText).toBe(
      'Новая правка исходного проекта',
    )
    expect(session.history.value).toBe(history)
    expect(session.localRevision.value).toBeNull()
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })
})

describe('project session characterization baseline', () => {
  it('records one applied change as one undo step and restores it with redo', async () => {
    const session = await openEditedSession()
    const before = session.imported.value!.scheme
    const pastLength = session.history.value!.past.length
    const edited = {
      ...before,
      parameters: { ...before.parameters, locationText: 'Отдельное действие истории' },
    }
    session.onProjectApplied(edited)
    expect(session.history.value!.past).toHaveLength(pastLength + 1)
    expect(session.history.value!.present).toBe(edited)
    expect(session.history.value!.future).toEqual([])
    session.stepBack()
    expect(session.imported.value!.scheme).toBe(before)
    session.stepForward()
    expect(session.imported.value!.scheme).toBe(edited)
  })

  it('clears project-scoped messages when another JSON project is opened', async () => {
    const session = await openEditedSession()
    session.localError.value = 'Ошибка прежнего проекта'
    session.localNotice.value = 'Сообщение прежнего проекта'
    await session.onFileSelected({
      target: {
        files: [{ name: 'next.json', size: raw.length, text: async () => raw }],
        value: '',
      },
    } as unknown as Event)
    expect(session.localError.value).toBe('')
    expect(session.localNotice.value).toBe('')
    expect(session.history.value!.past).toEqual([])
    expect(session.history.value!.future).toEqual([])
  })

  it('does not pin a sign catalog response after the project changed during the request', async () => {
    const session = await openEditedSession()
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      Response.json(
        String(input).includes('/catalog')
          ? { id: 7, documentCode: 'ГОСТ Р 52290', edition: 'учебная' }
          : [{ code: '1.25', revision: 2 }],
      ),
    )
    vi.stubGlobal('fetch', fetchMock)
    const before = session.imported.value!.scheme
    const pinning = session.pinCurrentSigns()
    edit(session, 'Правка во время чтения каталога')
    const history = session.history.value
    await pinning
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(session.imported.value!.scheme.parameters.locationText).toBe(
      'Правка во время чтения каталога',
    )
    expect(session.imported.value!.scheme).not.toBe(before)
    expect(session.history.value).toBe(history)
    expect(session.signPinMessage.value).toContain('Проект изменился; повторите закрепление')
  })
})

describe('JSON export does not acknowledge a database save', () => {
  it.each(['placement', 'road-node'] as const)(
    'retries unapplied %s input on returning online without creating a project revision',
    async (kind) => {
      let state!: ReturnType<typeof useProjectDocumentStore>
      const session = await openEditedSession((app) => {
        state = app.runWithContext(useProjectDocumentStore)
      })
      Object.assign(document, { visibilityState: 'visible' })
      const input =
        kind === 'road-node'
          ? { ...newRoadNodeDraft('junction'), metres: '-', name: 'Неприменённое примыкание' }
          : {
              id: null,
              kind: 'element' as const,
              anchor: 'AX' as const,
              x: '0',
              y: '0',
              elementKind: 'text' as const,
              width: '',
              height: '',
              text: 'Неприменённая надпись',
              fontSize: '14',
              bold: false,
            }
      if (input.kind === 'road-node') {
        state.roadNodeDirty = true
        state.pendingRoadNode = input
      } else {
        session.placementDirty.value = true
        session.pendingPlacement.value = input
      }
      local.saveRecoveryDraft.mockRejectedValueOnce(new Error('Временный отказ'))
      await vi.advanceTimersByTimeAsync(800)
      expect(session.recoveryStatus.value).toBe('error')
      const history = session.history.value
      window.dispatchEvent(new Event('online'))
      await vi.advanceTimersByTimeAsync(0)
      expect(local.saveRecoveryDraft.mock.calls.at(-1)?.[0]).toMatchObject({
        placementDraft: input,
      })
      expect(session.recoveryStatus.value).toBe('saved')
      expect(kind === 'road-node' ? state.pendingRoadNode : session.pendingPlacement.value).toEqual(
        input,
      )
      expect(kind === 'road-node' ? state.roadNodeDirty : session.placementDirty.value).toBe(true)
      expect(session.history.value).toBe(history)
      expect(local.saveLocalProject).not.toHaveBeenCalled()
      // A clean form may still have its old pending ref until the SFC's post-flush watcher.
      // Never resurrect that already-applied/cancelled input in the next recovery write.
      if (kind === 'road-node') state.roadNodeDirty = false
      else session.placementDirty.value = false
      await vi.advanceTimersByTimeAsync(800)
      expect(local.saveRecoveryDraft.mock.calls.at(-1)?.[0]).toMatchObject({ placementDraft: null })
    },
  )

  it('offers a separate project after a recovery conflict without claiming or dropping pending input', async () => {
    const session = await openEditedSession()
    useProjectDocumentStore().dispatch({
      type: 'revision',
      revision: 3,
      modified: session.modifiedSinceLocalSave.value,
    })
    session.detailsDirty.value = true
    const history = session.history.value
    local.heartbeat.mockRejectedValueOnce(
      new LocalApiError('revision-conflict', 'Копия открыта в другом окне.'),
    )
    await vi.advanceTimersByTimeAsync(20_000)
    expect(session.recoveryStatus.value).toBe('error')
    expect(session.localError.value).toContain('сначала примените ввод в формах')
    expect(session.localError.value).toContain('Сохранить как новый проект')
    expect(session.detailsDirty.value).toBe(true)
    expect(session.history.value).toBe(history)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('does not download the current project while form input is unapplied', async () => {
    const session = await openEditedSession()
    const createObjectURL = vi.fn(() => 'blob:unexpected')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    session.detailsDirty.value = true
    const history = session.history.value
    session.saveV5()
    await nextTick()
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(revokeObjectURL).not.toHaveBeenCalled()
    expect(session.history.value).toBe(history)
    expect(session.detailsDirty.value).toBe(true)
    expect(session.hasUnsavedWork.value).toBe(true)
  })

  it('keeps unsaved state and the recovery copy when the download has no save acknowledgement', async () => {
    const session = await openEditedSession()
    expect(session.recoveryStatus.value).toBe('saved')
    session.saveV5()
    await nextTick()
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(session.modifiedSinceLocalSave.value).toBe(true)
    expect(session.recoveryStatus.value).toBe('saved')
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('retains the unload warning after export when recovery writing failed', async () => {
    local.saveRecoveryDraft.mockRejectedValue(new Error('База недоступна'))
    const session = await openEditedSession()
    expect(session.recoveryStatus.value).toBe('error')
    session.saveV5()
    await nextTick()
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('retains open edits and the unload warning when another window has taken ownership', async () => {
    const session = await openEditedSession()
    const scheme = session.imported.value!.scheme
    local.heartbeat.mockRejectedValue(new Error('Копия открыта в другом окне.'))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(session.recoveryStatus.value).toBe('error')
    expect(session.imported.value!.scheme).toBe(scheme)
    expect(session.hasUnsavedWork.value).toBe(true)
    expect(session.localError.value).toContain('другом окне')
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(local.deleteRecoveryDraft).not.toHaveBeenCalled()
  })

  it('releases the owner on pagehide without sending a new snapshot', async () => {
    const session = await openEditedSession()
    const writes = local.saveRecoveryDraft.mock.calls.length
    window.dispatchEvent(new Event('pagehide'))
    expect(local.releaseOnExit).toHaveBeenCalledWith(session.activeRecoveryId.value)
    expect(local.saveRecoveryDraft).toHaveBeenCalledTimes(writes)
  })
})

it('lets another document consumer share live state without creating a second session or recovery queue', async () => {
  const listeners = vi.spyOn(window, 'addEventListener')
  let ownerApp!: App
  const session = await openEditedSession((app) => {
    ownerApp = app
  })
  const before = session.imported.value!
  const history = session.history.value
  const consumer = ownerApp.runWithContext(() => {
    return useProjectDocument()
  })
  expect(consumer.imported.value).toBe(before)
  expect(session.history.value).toBe(history)
  expect(vi.mocked(createRecoveryRepository)).toHaveBeenCalledTimes(1)
  expect(listeners.mock.calls.map(([name]) => name)).toEqual([
    'beforeunload',
    'pagehide',
    'pageshow',
    'focus',
    'online',
  ])
  expect(local.saveRecoveryDraft).toHaveBeenCalledTimes(1)
  const recoveryId = session.activeRecoveryId.value
  local.saveRecoveryDraft.mockResolvedValueOnce({ version: 2 })
  consumer.commitScheme({
    ...before.scheme,
    parameters: { ...before.scheme.parameters, locationText: 'Правка другого читателя' },
  })
  expect(session.imported.value!.scheme.parameters.locationText).toBe('Правка другого читателя')
  await nextTick()
  await vi.advanceTimersByTimeAsync(800)
  expect(local.saveRecoveryDraft).toHaveBeenCalledTimes(2)
  expect(session.recoveryStatus.value).toBe('saved')
  expect(local.saveRecoveryDraft.mock.calls.map(([input]) => input.sessionId)).toEqual([
    recoveryId,
    recoveryId,
  ])
  expect(vi.mocked(createRecoveryRepository)).toHaveBeenCalledTimes(1)
})
