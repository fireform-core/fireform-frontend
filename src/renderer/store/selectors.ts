interface StudioDraftState {
  templateName: string
  seededTemplateId: number | null
  fieldsEdited: boolean
  pdfChanged: boolean
  descriptionEdited: boolean
}

interface UnsavedWorkState {
  templates: { id: number; name: string }[]
  narrativeText: string
  narrativeDirty: boolean
  studioDraft: StudioDraftState
}

// Unsaved changes compared with the saved template (or anything entered for a new one)
export function selectStudioDraftDirty(state: UnsavedWorkState): boolean {
  const draft = state.studioDraft
  if (draft.fieldsEdited || draft.pdfChanged || draft.descriptionEdited) return true
  const saved = state.templates.find(t => t.id === draft.seededTemplateId)
  return draft.templateName.trim() !== (saved?.name ?? '').trim()
}

// Work that a reload, window close or quit would lose (see beforeunload in App)
export function selectHasUnsavedWork(state: UnsavedWorkState): boolean {
  return selectStudioDraftDirty(state) || (state.narrativeDirty && state.narrativeText.trim() !== '')
}

// Opening another template replaces the Studio context, so unsaved incident
// details need the same discard confirmation as an unsaved template draft.
export function selectStudioDiscardDirty(state: UnsavedWorkState): boolean {
  return selectHasUnsavedWork(state)
}
