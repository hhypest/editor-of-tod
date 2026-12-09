import {
  projectManagementReceipt,
  type ProjectManagementInput,
  projectRecordSchema,
  projectRevisionSchema,
  projectSummarySchema,
  type ProjectRecord,
  type ProjectRevision,
  type ProjectSummary,
} from '../domain/local-projects'
import type { Scheme } from '../domain/model'
import {
  recoveryRecordSchema,
  recoverySummarySchema,
  type RecoverySummary,
} from '../domain/recovery'
import { recoveryReceiptSchema } from '../application/recovery-contract'
import type { RecoveryRepository } from '../application/recovery-session'
import { ProjectRevisionError } from '../application/project-revisions'
import { localJson } from './json-response'
import { invalidLocalApiResponse, localApiErrorForStatus, unavailableLocalApi } from './api-error'

async function request(
  url: string,
  options?: RequestInit,
  revisionWrite = false,
): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, options)
  } catch {
    if (revisionWrite)
      throw new ProjectRevisionError(
        'unavailable',
        'Локальная база недоступна. Повторите сохранение после восстановления связи.',
      )
    throw unavailableLocalApi('Программа не отвечает. Перезапустите её и повторите действие.')
  }
  let body: unknown
  try {
    body = await localJson(response)
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Не удалось прочитать ответ программы.'
    if (revisionWrite) throw new ProjectRevisionError('invalid-response', message)
    throw invalidLocalApiResponse(message)
  }
  if (!response.ok) {
    const message =
      typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
        ? body.error
        : `Ошибка локальной базы (${response.status}).`
    if (revisionWrite)
      throw new ProjectRevisionError(response.status === 409 ? 'conflict' : 'failed', message)
    throw localApiErrorForStatus(response.status, message)
  }
  return body
}

function url(id: string): string {
  return `/api/projects/${encodeURIComponent(id)}`
}

export async function listLocalProjects(): Promise<ProjectSummary[]> {
  return projectSummarySchema.array().parse(await request('/api/projects'))
}

export async function getLocalProject(id: string): Promise<ProjectRecord> {
  return projectRecordSchema.parse(await request(url(id)))
}

export async function manageLocalProject(
  project: ProjectSummary,
  change: ProjectManagementInput['change'],
) {
  return projectManagementReceipt.parse(
    await request(url(project.id) + '/management', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedRevision: project.revision,
        expectedManagementVersion: project.managementVersion,
        change,
      }),
    }),
  )
}

export async function listLocalRevisions(id: string): Promise<ProjectRevision[]> {
  return projectRevisionSchema.array().parse(await request(`${url(id)}/revisions`))
}

export async function getLocalRevision(id: string, revision: number): Promise<ProjectRecord> {
  return projectRecordSchema.parse(await request(`${url(id)}/revisions/${revision}`))
}

export async function saveLocalProject(
  scheme: Scheme,
  expectedRevision: number,
): Promise<ProjectRecord> {
  return revisionRecord(
    await request(
      url(scheme.id),
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheme, expectedRevision }),
      },
      true,
    ),
  )
}

export async function restoreLocalRevision(
  id: string,
  sourceRevision: number,
  expectedRevision: number,
): Promise<ProjectRecord> {
  return revisionRecord(
    await request(
      `${url(id)}/restore`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceRevision, expectedRevision }),
      },
      true,
    ),
  )
}

function revisionRecord(body: unknown): ProjectRecord {
  const parsed = projectRecordSchema.safeParse(body)
  if (!parsed.success)
    throw new ProjectRevisionError(
      'invalid-response',
      'Не удалось проверить ответ локальной базы. Обновите список проектов перед повторным сохранением.',
    )
  return parsed.data
}

export async function listRecoveryDrafts(): Promise<RecoverySummary[]> {
  return recoverySummarySchema.array().parse(await request('/api/recovery'))
}

/** Each editor window gets an independent owner; source references remain local to a copy. */
export function createRecoveryRepository(windowOwnerId: string): RecoveryRepository & {
  releaseOnExit(recoveryCopyId: string): void
} {
  const endpoint = (id: string) => `/api/recovery/${encodeURIComponent(id)}`
  const post = (id: string, action: string, fields = {}) =>
    request(`${endpoint(id)}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ownerId: windowOwnerId, ...fields }),
    })
  return {
    async save(input, sourceSha256) {
      const scheme =
        sourceSha256 && input.scheme.source.kind === 'legacy-html-v1'
          ? {
              ...input.scheme,
              source: {
                kind: input.scheme.source.kind,
                importedAt: input.scheme.source.importedAt,
              },
            }
          : input.scheme
      return recoveryReceiptSchema.parse(
        await request(endpoint(input.sessionId), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...input, scheme, ownerId: windowOwnerId, sourceSha256 }),
        }),
      )
    },
    async claim(id, expectedVersion) {
      return recoveryRecordSchema.parse(await post(id, 'claim', { expectedVersion }))
    },
    async remove(id, expectedVersion) {
      await request(endpoint(id), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ownerId: windowOwnerId, expectedVersion }),
      })
    },
    async heartbeat(id) {
      await post(id, 'heartbeat')
    },
    async release(id) {
      await post(id, 'release')
    },
    releaseOnExit(id) {
      navigator.sendBeacon(
        `${endpoint(id)}/release`,
        new Blob([JSON.stringify({ ownerId: windowOwnerId })], { type: 'application/json' }),
      )
    },
  }
}
