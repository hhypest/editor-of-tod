import type { DatabaseSync } from 'node:sqlite'
import type { TransactionRunner } from '../transaction-runner.ts'
import { NormativeDocumentRepository } from './normative-document-repository.ts'
import { NormativeDocumentService } from './normative-document-service.ts'
import { DocumentTextRepository } from './document-text-repository.ts'
import { DeleteNormativeDocument, type SignDocumentUsage } from './delete-normative-document.ts'
import { ParameterConfirmationRepository } from '../parameters/confirmation-repository.ts'

export function createDocumentStorage(
  db: DatabaseSync,
  signDocumentReferences: SignDocumentUsage,
  transactions: TransactionRunner,
  clock: () => string,
) {
  const documents = new NormativeDocumentRepository(db, clock)
  const documentService = new NormativeDocumentService(documents, (id) =>
    signDocumentReferences.countBatches(id),
  )
  const documentText = new DocumentTextRepository(db)
  const parameterConfirmations = new ParameterConfirmationRepository(db, clock)
  const deleteDocumentCommand = new DeleteNormativeDocument(
    documents,
    documentText,
    parameterConfirmations,
    signDocumentReferences,
    transactions,
  )

  return { documents, documentService, documentText, parameterConfirmations, deleteDocumentCommand }
}
