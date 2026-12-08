import { revisionDelivery, type RevisionCursor } from '../application/project-revisions'
import type { Ref } from 'vue'
import type { Scheme } from '../domain/model'
import { exportSchemeJson, MAX_PROJECT_FILE_BYTES, SchemeImportError } from '../domain/import'
import type { useProjectDocument } from './useProjectDocument'
import { reportError } from '../services/diagnostics'

import { importProjectDocument, newProjectDocument } from '../application/project-opening'

export interface ProjectFileEditor {
  projectDocument: Pick<
    ReturnType<typeof useProjectDocument>,
    'imported' | 'errorMessage' | 'loading' | 'openDocument'
  >
  editorDirty: Readonly<Ref<boolean>>
  hasUnsavedWork: Readonly<Ref<boolean>>
  localError: Ref<string>
  localNotice: Ref<string>
  cursor(): RevisionCursor
  beginSession(): void
  flushRecovery(): Promise<boolean>
  onProjectOpened(reason?: 'new' | 'assembled'): void
}

export function useProjectFiles(
  editor: ProjectFileEditor,
  download: (scheme: Scheme, content: string, suffix: string) => void,
) {
  const {
    projectDocument,
    editorDirty,
    hasUnsavedWork,
    localError,
    localNotice,
    beginSession,
    flushRecovery,
    onProjectOpened,
  } = editor
  const { imported, errorMessage, loading } = projectDocument
  let request = 0
  async function onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (
      hasUnsavedWork.value &&
      !window.confirm('Есть правки без сохранённой копии. Открыть другой проект?')
    )
      return
    const attempt = ++request
    const cursor = editor.cursor()
    const current = () =>
      attempt === request && revisionDelivery(cursor, editor.cursor()) === 'current'
    loading.value = true
    errorMessage.value = ''
    try {
      if (file.size > MAX_PROJECT_FILE_BYTES) {
        errorMessage.value = 'Файл проекта больше 32 МБ.'
        return
      }
      if (hasUnsavedWork.value && !(await flushRecovery())) return
      if (!current()) return
      const document = importProjectDocument(await file.text(), file.name)
      if (!current()) return
      beginSession()
      localError.value = ''
      localNotice.value = ''
      projectDocument.openDocument(document)
      onProjectOpened()
    } catch (error) {
      if (!current()) return
      // Журнал получает только тип ошибки и место кода; имя файла и введённые значения не записываются.
      reportError('Открытие JSON-проекта', error)
      errorMessage.value =
        error instanceof SchemeImportError ? error.message : 'Не удалось прочитать выбранный файл.'
    } finally {
      if (request === attempt) loading.value = false
    }
  }

  function exportCurrentProject(): void {
    if (imported.value && !editorDirty.value) {
      download(imported.value.scheme, exportSchemeJson(imported.value.scheme), 'v10')
    }
  }

  function exportOriginalProject(): void {
    if (imported.value?.scheme.source.kind === 'legacy-html-v1') {
      download(imported.value.scheme, imported.value.scheme.source.originalJson, 'original_v1')
    }
  }

  async function createProject(scheme: Scheme): Promise<void> {
    const document = newProjectDocument(scheme)
    if (!document) {
      localError.value = 'Новую схему можно начать только с карточки ПУ-66 из локального реестра.'
      return
    }
    if (
      hasUnsavedWork.value &&
      !window.confirm('Есть правки без сохранённой копии. Создать другой проект?')
    )
      return
    const attempt = ++request
    loading.value = false
    const cursor = editor.cursor()
    if (hasUnsavedWork.value && !(await flushRecovery())) return
    if (attempt !== request || revisionDelivery(cursor, editor.cursor()) !== 'current') return
    beginSession()
    projectDocument.openDocument(document)
    localError.value = ''
    localNotice.value = ''
    errorMessage.value = ''
    onProjectOpened(scheme.placements.length ? 'assembled' : 'new')
  }

  return { onFileSelected, exportCurrentProject, exportOriginalProject, createProject }
}
