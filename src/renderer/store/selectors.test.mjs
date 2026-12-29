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
