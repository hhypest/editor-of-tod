import type { Pu66CliCommands } from './pu66/storage.ts'
import type { SignImportCommands } from './signs/import-commands.ts'

/** Only the commands needed by the file import CLI. */
export interface ImportCliStorage
  extends Pu66CliCommands, Pick<SignImportCommands, 'planSigns' | 'importSigns' | 'createBackup'> {
  readonly backupDirectory: string
}
