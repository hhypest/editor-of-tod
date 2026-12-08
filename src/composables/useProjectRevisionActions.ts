import type { Ref } from 'vue'
import type { ImportResult } from '../domain/import'
import type { Scheme } from '../domain/model'
import type { useProjectSessionUiStore } from '../stores/project-session-ui'
import {
  RestoreProjectRevision,
  SaveProjectRevision,
  revisionDelivery,
  type ProjectRevisionRepository,
  type RevisionCursor,
} from '../application/project-revisions'

export type RevisionEditor = {
  imported: Ref<ImportResult | null>
  runLocal: ReturnType<typeof useProjectSessionUiStore>['runLocal']
  acknowledgeRevision(revision: number, modified: boolean): void
  openSavedCopy(result: ImportResult, revision: number): void
  localRevision: Ref<number | null>
  localBusy: Ref<boolean>
  loading: Ref<boolean>
  editorDirty: Readonly<Ref<boolean>>
  hasUnsavedWork: Readonly<Ref<boolean>>
  localError: Ref<string>
  localNotice: Ref<string>
  projectsRefreshKey: Ref<number>
  cursor(): RevisionCursor
  recoveryId(): string
  beginSession(): void
  openProjectRecord(scheme: Scheme, revision: number, storedSchemaVersion?: number): void
  flushRecovery(): Promise<boolean>
  clearRecovery(id: string): Promise<void>
  showLocalError(cause: unknown): void
}

/** Vue adapter owns confirmation, notices and recovery; workflows own revision writes. */
export function useProjectRevisionActions(
  editor: RevisionEditor,
  repository: ProjectRevisionRepository,
) {
  const blocked = () => editor.localBusy.value || editor.loading.value
  const begin = () => {
    editor.localError.value = ''
    editor.localNotice.value = ''
  }
  const showError = (cause: unknown, started: RevisionCursor) => {
    if (revisionDelivery(started, editor.cursor()) === 'switched') return false
    editor.showLocalError(cause)
    return true
  }
  const cleanRecovery = async (id: string, started: RevisionCursor) => {
    try {
      await editor.clearRecovery(id)
    } catch {
      if (revisionDelivery(started, editor.cursor()) !== 'switched')
        editor.localNotice.value +=
          ' Копию восстановления удалить не удалось — её можно удалить в разделе «Проекты».'
    }
  }

  async function save(copy: boolean): Promise<void> {
    const scheme = editor.imported.value?.scheme
    if (!scheme || editor.editorDirty.value || blocked()) return
    const cursor = editor.cursor()
    const recoveryId = editor.recoveryId()
    await editor.runLocal(
      copy ? 'save-copy' : 'save',
      async () => {
        begin()
        const result = await SaveProjectRevision(
          repository,
          {
            scheme,
            expectedRevision: editor.localRevision.value ?? 0,
            cursor,
            ...(copy
              ? { copy: { id: crypto.randomUUID(), createdAt: new Date().toISOString() } }
              : {}),
          },
          editor.cursor,
        )
        // Another microtask can edit or switch sessions after the workflow returns.
        const delivery = revisionDelivery(cursor, editor.cursor())
        editor.projectsRefreshKey.value++
        if (delivery === 'switched') return
        if (copy) {
          if (delivery === 'edited') {
            editor.localNotice.value =
              'Отдельная копия сохранена в «Мои проекты». Более новые правки остались в открытом исходном проекте; сохраните их отдельно.'
            return
          }
          editor.beginSession()
          editor.openSavedCopy(
            { ...editor.imported.value!, scheme: result.record.scheme },
            result.record.revision,
          )
          editor.localNotice.value =
            'Создана отдельная копия проекта — она появилась в «Мои проекты».'
        } else {
          editor.acknowledgeRevision(result.record.revision, delivery === 'edited')
          editor.localNotice.value = `Проект сохранён на этом компьютере (версия ${result.record.revision}). Он есть в списке «Мои проекты».`
          if (delivery === 'edited')
            editor.localNotice.value +=
              ' Более новые правки остались открытыми; сохраните их отдельно.'
        }
        if (delivery === 'current') await cleanRecovery(recoveryId, editor.cursor())
      },
      (cause) => showError(cause, cursor),
    )
  }

  async function restoreLocal(id: string, sourceRevision: number, expectedRevision: number) {
    if (
      blocked() ||
      editor.imported.value?.scheme.id !== id ||
      editor.localRevision.value !== expectedRevision
    )
      return
    if (
      !window.confirm(
        `Вернуться к версии ${sourceRevision}? Она сохранится как новая версия проекта. Несохранённые правки в открытой вкладке будут заменены; текущая версия останется в списке версий.`,
      )
    )
      return
    const cursor = editor.cursor()
    await editor.runLocal(
      'restore',
      async () => {
        begin()
        if (editor.hasUnsavedWork.value && !(await editor.flushRecovery())) return
        if (revisionDelivery(cursor, editor.cursor()) !== 'current') {
          if (revisionDelivery(cursor, editor.cursor()) === 'edited')
            editor.localNotice.value = 'Правки изменились; подтвердите возврат к версии заново.'
          return
        }
        const result = await RestoreProjectRevision(
          repository,
          { id, sourceRevision, expectedRevision, cursor },
          editor.cursor,
        )
        // Another microtask can edit or switch sessions after the workflow returns.
        const delivery = revisionDelivery(cursor, editor.cursor())
        editor.projectsRefreshKey.value++
        if (delivery === 'switched') return
        if (delivery === 'current')
          editor.openProjectRecord(result.record.scheme, result.record.revision)
        else {
          editor.acknowledgeRevision(result.record.revision, true)
        }
        editor.localNotice.value = `Проект возвращён к версии ${sourceRevision} и сохранён как версия ${result.record.revision}.`
        if (delivery === 'edited')
          editor.localNotice.value +=
            ' Более новые правки остались открытыми; сохраните их отдельно или откройте восстановленную версию из «Мои проекты».'
      },
      (cause) => showError(cause, cursor),
    )
  }

  return { saveLocally: () => save(false), saveAsNew: () => save(true), restoreLocal }
}
