import type { Migration } from './migration.ts'

export const projectManagement: Migration = {
  from: 13,
  to: 14,
  name: 'project-management',
  run({ db }) {
    db.exec(`
      BEGIN;
      CREATE TABLE IF NOT EXISTS project_management (
        id TEXT PRIMARY KEY REFERENCES project_drafts(id),
        note TEXT NOT NULL,
        archived_at TEXT,
        management_version INTEGER NOT NULL CHECK(management_version > 0)
      );
      PRAGMA user_version = 14;
      COMMIT;
    `)
  },
}
