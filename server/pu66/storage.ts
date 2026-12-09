import type { DatabaseSync } from 'node:sqlite'
import type { TransactionRunner } from '../transaction-runner.ts'
import { Pu66KeyResolver } from './key-resolver.ts'
import { Pu66Repository } from './repository.ts'
import { Pu66LifecycleRepository } from './lifecycle-repository.ts'
import { Pu66LifecycleService } from './lifecycle-service.ts'
import { Pu66ImportRepository } from './import-repository.ts'
import { Pu66ImportService } from './import-service.ts'
import { Pu66VerificationRepository } from './verification-repository.ts'
import type { Pu66ImportCommands } from '../pu66-web-import.ts'
import type { Pu66LifecycleCommands } from '../pu66-lifecycle.ts'

export type Pu66CardReader = Pick<Pu66Repository, 'list' | 'getScheme' | 'getNorms'>
export type Pu66CliCommands = {
  planPu66: Pu66ImportService['plan']
  importPu66: Pu66ImportService['record']
}

export function createPu66Storage(
  db: DatabaseSync,
  transactions: TransactionRunner,
  clock: () => string,
) {
  const pu66Keys = new Pu66KeyResolver(db)
  const pu66 = new Pu66Repository(db, pu66Keys)
  const pu66Lifecycle = new Pu66LifecycleRepository(db, pu66Keys, clock)
  const pu66LifecycleService = new Pu66LifecycleService(pu66, pu66Lifecycle, transactions, clock)
  const pu66Imports = new Pu66ImportService(
    new Pu66ImportRepository(db, (key) => pu66Lifecycle.getStatus(key), clock),
    pu66LifecycleService,
    pu66Lifecycle,
    transactions,
  )
  const pu66Verifications = new Pu66VerificationRepository(
    db,
    pu66Keys,
    (key) => pu66Lifecycle.getStatus(key),
    clock,
  )

  return { pu66, pu66Lifecycle, pu66LifecycleService, pu66Imports, pu66Verifications }
}

export function createPu66Ports(
  {
    pu66,
    pu66Lifecycle,
    pu66LifecycleService,
    pu66Imports,
    pu66Verifications,
  }: ReturnType<typeof createPu66Storage>,
  createBackup: () => Promise<string>,
) {
  const cli: Pu66CliCommands = {
    planPu66: (entries) => pu66Imports.plan(entries),
    importPu66: (entries, restoration) => pu66Imports.record(entries, restoration),
  }
  const importCommands: Pu66ImportCommands = {
    planPu66Import: (entries, restoration) => pu66Imports.preview(entries, restoration),
    importPu66: cli.importPu66,
    createBackup,
  }
  const lifecycleCommands: Pu66LifecycleCommands = {
    planPu66Lifecycle: (input) => pu66LifecycleService.plan(input),
    recordPu66Lifecycle: (input, fingerprint) => pu66LifecycleService.record(input, fingerprint),
    createBackup,
  }
  return {
    http: {
      cards: pu66,
      lifecycle: pu66Lifecycle,
      verifications: pu66Verifications,
      lifecycleCommands,
      importCommands,
    },
    cli,
  }
}
