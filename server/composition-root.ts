import { openDatabase } from './database/connection.ts'
import { migrateDatabase } from './database/migration-runner.ts'
import { LegacyRegistryRepository } from './legacy/legacy-registry-repository.ts'
import { initialNormativeEntries } from './legacy/initial-normative-entries.ts'
import { SqliteTransactionRunner } from './database/transaction-runner.ts'

import { createProjectStorage } from './projects/storage.ts'
import { createPu66Storage } from './pu66/storage.ts'
import { createSignStorage } from './signs/storage.ts'
import { createDocumentStorage } from './documents/storage.ts'

/** Assemble one server's adapters on one connection; close it if initialization fails.
 * The caller owns the returned connection after successful initialization.
 */
export function createServerServices(
  path: string,
  now: () => string = () => new Date().toISOString(),
) {
  const clock = () => now()
  const db = openDatabase(path)
  try {
    const migration = migrateDatabase(db, { path, now: clock })
    const transactions = new SqliteTransactionRunner(db)
    const projects = createProjectStorage(db, clock)
    const legacy = new LegacyRegistryRepository(db, clock)
    const pu66 = createPu66Storage(db, transactions, clock)
    const { signCatalog, signDocumentReferences } = createSignStorage(db, clock)
    const documents = createDocumentStorage(db, signDocumentReferences, transactions, clock)
    if (legacy.listNormative().length === 0) {
      for (const entry of initialNormativeEntries) legacy.saveNormative(entry, 0)
    }
    return {
      db,
      migration,
      ...projects,
      legacy,
      ...pu66,
      signCatalog,
      ...documents,
    }
  } catch (error) {
    // A failed multi-statement migration can leave a transaction open.
    try {
      db.exec('ROLLBACK')
    } catch {
      // No transaction was active.
    }
    db.close()
    throw error
  }
}

export type ServerServices = ReturnType<typeof createServerServices>
