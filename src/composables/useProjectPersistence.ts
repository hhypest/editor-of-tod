import { revisionDelivery } from '../application/project-revisions'
import type { ProjectRecord } from '../domain/local-projects'
import type { ProjectRevisionRepository } from '../application/project-revisions'
import { useProjectRevisionActions, type RevisionEditor } from './useProjectRevisionActions'

export interface ProjectPersistenceRepository extends ProjectRevisionRepository {
  get(id: string): Promise<ProjectRecord>
}

/** Local reads and existing save/restore workflows share the same editor and operation lock. */
export function useProjectPersistence(
  editor: RevisionEditor,
  repository: ProjectPersistenceRepository,
) {
  const revisions = useProjectRevisionActions(editor, repository)

  async function openLocal(id: string): Promise<void> {
    if (editor.localBusy.value || editor.loading.value) return
    if (
      editor.hasUnsavedWork.value &&
      !window.confirm('Есть несохранённые правки. Открыть другой проект?')
    )
      return
    const cursor = editor.cursor()
    const current = () => revisionDelivery(cursor, editor.cursor()) === 'current'
    await editor.runLocal(
      'open',
      async () => {
        if (editor.hasUnsavedWork.value && !(await editor.flushRecovery())) return
        if (!current()) return
        editor.localError.value = ''
        editor.localNotice.value = ''
        const record = await repository.get(id)
        if (!current()) return
        editor.openProjectRecord(record.scheme, record.revision, record.storedSchemaVersion)
      },
      (cause) => {
        if (!current()) return false
        editor.showLocalError(cause)
        return true
      },
    )
  }

  return { ...revisions, openLocal }
}
