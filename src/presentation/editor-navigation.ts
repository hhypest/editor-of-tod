export const editorStages = ['source', 'geometry', 'objects', 'review'] as const
export type EditorStage = (typeof editorStages)[number]
export type EditorView = 'projects' | EditorStage | 'registries' | 'help'
export const stageLabels = {
  source: ['Исходные данные', 'Переезд и ПУ-66'],
  geometry: ['Схема движения', 'Размеры и вариант'],
  objects: ['Знаки и объекты', 'Поле и свойства'],
  review: ['Проверка и лист', 'A4 для сверки'],
} as const
export type ProjectTab = 'new' | 'file' | 'local'
export type RegistryTab = 'imports' | 'documents' | 'parameters' | 'entries' | 'diagnostics'
export type SetupImportTarget =
  'pdf-sign-import' | 'pu66-import' | 'normative-documents' | 'normative-parameters'
