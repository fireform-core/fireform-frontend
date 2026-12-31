import assert from 'node:assert/strict'
import test from 'node:test'
import { selectStudioDiscardDirty } from './selectors.ts'

function state(overrides = {}) {
  return {
    templates: [],
    narrativeText: '',
    narrativeDirty: false,
    studioDraft: {
      templateName: '',
      seededTemplateId: null,
      fieldsEdited: false,
      pdfChanged: false,
      descriptionEdited: false,
    },
    ...overrides,
  }
}

test('unsaved incident narrative requires discard confirmation', () => {
  assert.equal(
    selectStudioDiscardDirty(state({ narrativeText: 'Kitchen fire', narrativeDirty: true })),
    true
  )
})

test('filled or empty narrative does not require confirmation on its own', () => {
  assert.equal(
    selectStudioDiscardDirty(state({ narrativeText: 'Kitchen fire', narrativeDirty: false })),
    false
  )
  assert.equal(
    selectStudioDiscardDirty(state({ narrativeText: '   ', narrativeDirty: true })),
    false
  )
})

test('unsaved Studio draft still requires discard confirmation', () => {
  const draft = state().studioDraft
  assert.equal(
    selectStudioDiscardDirty(state({ studioDraft: { ...draft, descriptionEdited: true } })),
    true
  )
})

import {
  canStartFillJob,
  completeFillJob,
  createFillJob,
  failFillJob,
  shouldApplyFillResult,
} from './fillJob.ts'

test('only one fill runs at a time', () => {
  const job = createFillJob(1, 7, 'Incident report', 'Kitchen fire', 100)
  assert.equal(canStartFillJob(null), true)
  assert.equal(canStartFillJob(job), false)
  assert.equal(canStartFillJob(completeFillJob(job, 1, '/tmp/filled.pdf', 200)), true)
})

test('late fill completion only applies to its own template', () => {
  const job = createFillJob(1, 7, 'Incident report', 'Kitchen fire', 100)
  const done = completeFillJob(job, 1, '/tmp/filled.pdf', 200)
  assert.equal(done.status, 'success')
  assert.equal(done.outputPath, '/tmp/filled.pdf')
  assert.equal(shouldApplyFillResult(done, 7), true)
  assert.equal(shouldApplyFillResult(done, 8), false)
  assert.equal(shouldApplyFillResult(done, null), false)
})

test('stale fill completion and failure are ignored', () => {
  const job = createFillJob(2, 7, 'Incident report', 'Kitchen fire', 100)
  assert.equal(completeFillJob(job, 1, '/tmp/old.pdf', 200), null)
  assert.equal(failFillJob(job, 1, 'old failure', 200), null)
  const failed = failFillJob(job, 2, 'backend offline', 200)
  assert.equal(failed.status, 'error')
  assert.equal(failed.error, 'backend offline')
})
