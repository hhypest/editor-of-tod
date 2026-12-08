import { describe, expect, it } from 'vitest'
import raw from '../../../tests/fixtures/manual-v1.json?raw'
import { importSchemeJson } from '../../domain/import'
import { emptyDocument, transitionDocument, transitionOperation } from '../project-document'

describe('project document transitions', () => {
  const result = importSchemeJson(raw)
  const input = {
    result,
    revision: null,
    modified: false,
    selectedPlacementId: null,
    fileName: 'synthetic.json',
  }
  it.each([
    [null, false],
    [null, true],
    [3, false],
    [3, true],
  ] as const)('opens revision %s with modified=%s', (revision, modified) => {
    const state = transitionDocument(emptyDocument(), {
      type: 'open',
      input: { ...input, revision, modified },
    })
    expect(state).toMatchObject({
      kind: 'open',
      revision,
      modified,
      history: { past: [], present: result.scheme, future: [] },
    })
  })

  it('refuses document-only transitions in an empty session and invalid local revisions', () => {
    const empty = emptyDocument()
    expect(transitionDocument(empty, { type: 'forms', patch: { roadNodeDirty: true } })).toBe(empty)
    expect(transitionDocument(empty, { type: 'revision', revision: 2, modified: true })).toBe(empty)
    const opened = transitionDocument(empty, { type: 'open', input })
    expect(
      transitionDocument(opened, { type: 'commit', scheme: { ...result.scheme, id: 'other' } }),
    ).toBe(opened)
    expect(() =>
      transitionDocument(empty, { type: 'open', input: { ...input, revision: 0 } }),
    ).toThrow(RangeError)
    expect(() =>
      transitionDocument(opened, { type: 'revision', revision: 0, modified: false }),
    ).toThrow(RangeError)
  })

  it.each(['conflict', 'failed'] as const)(
    'retries after %s and keeps a running command exclusive',
    (type) => {
      const running = transitionOperation({ kind: 'idle' }, { type: 'start', command: 'save' })
      expect(transitionOperation(running, { type: 'start', command: 'open' })).toBe(running)
      const outcome = transitionOperation(running, { type })
      expect(outcome).toEqual({ kind: type, command: 'save' })
      const retry = transitionOperation(outcome, { type: 'start', command: 'save-copy' })
      expect(transitionOperation(retry, { type: 'finish' })).toEqual({ kind: 'idle' })
    },
  )
})
