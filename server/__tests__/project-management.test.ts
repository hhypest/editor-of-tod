import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { createServerRuntime } from '../server-runtime'
import { RevisionConflict } from '../storage-errors'
import { importSchemeJson } from '../../src/domain/import'
import type { ProjectManagementInput } from '../../src/domain/local-projects'

const scheme = importSchemeJson(readFileSync('tests/fixtures/manual-v1.json', 'utf8')).scheme
const input = (
  version: number,
  change: ProjectManagementInput['change'],
): ProjectManagementInput => ({ expectedRevision: 2, expectedManagementVersion: version, change })

describe('project archive and independent local notes', () => {
  it('backs up the active project, persists its note and returns the original history after restart', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'tod-project-archive-')),
      path = join(directory, 'registry.sqlite')
    let runtime = createServerRuntime(path)
    try {
      const changed = {
        ...scheme,
        parameters: { ...scheme.parameters, locationText: 'Учебный участок № 2' },
      }
      const projects = runtime.http.projects
      projects.save(scheme, 0)
      projects.save(changed, 1)
      const backup = vi.fn(runtime.http.createBackup)
      await projects.manage(
        scheme.id,
        input(0, { action: 'note', note: 'Учебная заметка' }),
        backup,
      )
      await expect(
        projects.manage(scheme.id, input(0, { action: 'archive' }), backup),
      ).rejects.toThrow(RevisionConflict)
      expect(backup).not.toHaveBeenCalled()
      const receipt = await projects.manage(scheme.id, input(1, { action: 'archive' }), backup)
      expect(backup).toHaveBeenCalledTimes(1)
      const copy = new DatabaseSync(join(directory, 'backups', receipt.backup!), { readOnly: true })
      try {
        expect(
          copy
            .prepare('SELECT note, archived_at FROM project_management WHERE id=?')
            .get(scheme.id),
        ).toEqual({ note: 'Учебная заметка', archived_at: null })
        expect(
          copy.prepare('SELECT count(*) AS n FROM project_revisions WHERE id=?').get(scheme.id),
        ).toEqual({ n: 2 })
      } finally {
        copy.close()
      }
      expect(projects.get(scheme.id)).toBeNull()
      expect(() => projects.save(scheme, 2)).toThrow('архиве')
      expect(() => projects.restore(scheme.id, 1, 2)).toThrow(RevisionConflict)
      runtime.close()
      runtime = createServerRuntime(path)
      const reopened = runtime.http.projects
      expect(reopened.list()[0]).toMatchObject({
        revision: 2,
        note: 'Учебная заметка',
        managementVersion: 2,
        archivedAt: expect.any(String),
      })
      await reopened.manage(scheme.id, input(2, { action: 'unarchive' }), backup)
      expect(reopened.get(scheme.id)?.scheme).toEqual(changed)
      expect(reopened.getRevision(scheme.id, 1)?.scheme).toEqual(scheme)
      expect(reopened.listRevisions(scheme.id).map((r) => r.revision)).toEqual([2, 1])
      expect(reopened.list()[0]).toMatchObject({
        archivedAt: null,
        note: 'Учебная заметка',
        managementVersion: 3,
      })
    } finally {
      runtime.close()
      rmSync(directory, { recursive: true, force: true })
    }
  })
  it('preserves the project on backup failure and rechecks revisions when another window saves during backup', async () => {
    const runtime = createServerRuntime(':memory:')
    const projects = runtime.http.projects
    try {
      projects.save(scheme, 0)
      const updated = {
        ...scheme,
        parameters: { ...scheme.parameters, locationText: 'Правка из второго окна' },
      }
      const command = { ...input(0, { action: 'archive' }), expectedRevision: 1 }
      await expect(
        projects.manage(scheme.id, command, async () => {
          throw new Error('test: disk full')
        }),
      ).rejects.toThrow('disk full')
      expect(projects.list()[0]?.archivedAt).toBeNull()
      await expect(
        projects.manage(scheme.id, command, async () => {
          projects.save(updated, 1)
          return 'test.sqlite'
        }),
      ).rejects.toThrow(RevisionConflict)
      expect(projects.get(scheme.id)?.scheme).toEqual(updated)
      expect(projects.list()[0]).toMatchObject({ archivedAt: null, managementVersion: 0 })
    } finally {
      runtime.close()
    }
  })
})
