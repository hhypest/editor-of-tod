import type { DocumentMeta } from '../domain/normative-documents'
export function emptyDocumentMeta(today: string): DocumentMeta {
  return {
    code: '',
    edition: '',
    title: '',
    kind: 'other',
    effectiveFrom: '',
    amendsId: null,
    note: '',
    actualCheckedAt: today,
  }
}

export function megabytes(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(1).replace('.', ',')
}
