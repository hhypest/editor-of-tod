import type { DatabaseSync } from 'node:sqlite'
import { SignCatalogRepository } from './catalog-repository.ts'
import { SignCatalogDocumentReferences } from './document-references.ts'
import type { SignImportCommands } from './import-commands.ts'

export type SignCatalogRead = Pick<
  SignCatalogRepository,
  'list' | 'latest' | 'getMetadata' | 'getPng'
>

export function createSignStorage(db: DatabaseSync, clock: () => string) {
  return {
    signCatalog: new SignCatalogRepository(db, clock),
    signDocumentReferences: new SignCatalogDocumentReferences(db),
  }
}
export function createSignImportCommands(
  catalog: Pick<SignCatalogRepository, 'plan' | 'import' | 'latest'>,
  sources: Pick<SignImportCommands, 'getDocument' | 'getDocumentPdf' | 'createBackup'>,
): SignImportCommands {
  return {
    ...sources,
    latestSignCatalog: () => catalog.latest(),
    planSigns: (entries, source) => catalog.plan(entries, source),
    importSigns: (entries, source) => catalog.import(entries, source),
  }
}
