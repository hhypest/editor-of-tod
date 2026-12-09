import { createServerServices, type ServerServices } from './composition-root.ts'
import { databaseBackupDirectory, createManualBackup } from './database/backups.ts'
import { readSchemaVersion } from './database/schema-version.ts'
import type { HttpServerDependencies } from './http/server.ts'
import type { ImportCliStorage } from './import-commands.ts'
import { createSignImportCommands } from './signs/storage.ts'
import { createPu66Ports } from './pu66/storage.ts'

/** Composition root for production consumers on one caller-owned connection. */
export function createServerRuntime(
  path: string,
  now: () => string = () => new Date().toISOString(),
) {
  const clock = () => now()
  return composeServerRuntime(path, createServerServices(path, clock), clock)
}

/** Wire an initialized set of services; ownership of its connection transfers to the runtime. */
export function composeServerRuntime(path: string, services: ServerServices, now: () => string) {
  const clock = () => now()
  const {
    db,
    projects,
    recovery,
    legacy,
    pu66,
    signCatalog,
    documents,
    documentService,
    documentText,
    parameterConfirmations,
    deleteDocumentCommand,
  } = services
  const backupDirectory = databaseBackupDirectory(path)
  const createBackup = () => createManualBackup(db, path, clock)
  const schemaVersion = () => readSchemaVersion(db)
  const pu66Ports = createPu66Ports(services, createBackup)
  const listDocuments = () => documents.list()
  const listParameterConfirmations = () => parameterConfirmations.list()
  const getDocument = (id: number) => documents.get(id)
  const getDocumentPdf = (id: number) => documents.getPdf(id)
  const signImportCommands = createSignImportCommands(signCatalog, {
    getDocument,
    getDocumentPdf,
    createBackup,
  })
  const http: HttpServerDependencies = {
    path,
    projects,
    recovery,
    legacy,
    createBackup,
    pu66: pu66Ports.http,
    signs: { catalog: signCatalog, importCommands: signImportCommands },
    documents: {
      documents: {
        list: listDocuments,
        getPdf: getDocumentPdf,
        update: (id, meta) => documentService.update(id, meta),
        delete: (id) => deleteDocumentCommand.execute(id),
      },
      importCommands: {
        listDocuments,
        addDocument: (meta, filename, pdf, sha256) =>
          documentService.add(meta, filename, pdf, sha256),
        createBackup,
      },
      signImportCommands,
    },
    parameters: {
      listDocuments,
      getDocument,
      getDocumentPdf,
      getDocumentText: (id) => documentText.get(id),
      saveDocumentText: (id, pages) => documentText.save(id, pages),
      listParameterConfirmations,
      addParameterConfirmation: (input) => parameterConfirmations.add(input),
    },
    diagnostics: {
      path,
      backupDirectory,
      schemaVersion,
      listPu66: () => pu66.list(),
      listProjects: () => projects.list(),
      listRecoveries: () => recovery.list(),
      listDocuments,
      listParameterConfirmations,
      latestSignCatalog: signImportCommands.latestSignCatalog,
    },
  }
  const imports: ImportCliStorage = {
    backupDirectory,
    createBackup,
    ...pu66Ports.cli,
    planSigns: signImportCommands.planSigns,
    importSigns: signImportCommands.importSigns,
  }
  return {
    path,
    backupDirectory,
    ...services.migration,
    schemaVersion,
    http,
    imports,
    close: () => db.close(),
  }
}

export type ServerRuntime = ReturnType<typeof createServerRuntime>
