import { documentStatuses, type DocumentRecord } from '../domain/normative-documents'
export function signDocumentOptions(documents: readonly DocumentRecord[], today: string) {
  const statuses = documentStatuses(documents, today)
  return documents
    .filter((document) => document.kind === 'signs' && document.amendsId === null)
    .map((document) => ({ document, status: statuses.get(document.id)?.kind ?? 'undated' }))
    .sort((a, b) => Number(b.status === 'current') - Number(a.status === 'current'))
}
