import { create } from 'zustand'
import { useStore } from '../../store'
import {
  exportForm,
  extractFormValues,
  fetchTemplateFields,
  type FormField,
  type FormValues,
} from '../../lib/api'
import { saveLastOutputPath } from '../../lib/storage'

/**
 * One Fill Forms session: the forms picked for an incident and, per form, its
 * fields, answers, review state and export result. Memory only (answers may hold
 * incident PII) and kept in a store so it survives switching app tabs.
 * The narrative itself stays in the main store (`narrativeText`).
 */

type TaskStatus = 'idle' | 'waiting' | 'running' | 'done' | 'failed'

export interface FormDoc {
  // null until loaded from the template PDF
  fields: FormField[] | null
  fieldsError: string | null
  values: FormValues
  // Fields the user typed in (or cleared). An AI fill never overwrites these.
  edited: string[]
  fill: { status: TaskStatus; error?: string }
  reviewed: boolean
  saved: { status: TaskStatus; error?: string; path?: string; warning?: string | null }
}

export type FillMode = 'dictation' | 'manual' | 'export'

interface FillSession {
  screen: 'choose' | 'fill'
  selectedIds: number[]
  activeId: number | null
  mode: FillMode
  // Field whose place on the PDF is outlined
  focusedField: string | null
  recording: boolean
  docs: Record<number, FormDoc>

  chooseForms: () => void
  cancelChoosing: () => void
  setSelection: (ids: number[]) => void
  setActive: (id: number) => void
  setMode: (mode: FillMode) => void
  focusField: (name: string | null) => void
  setRecording: (recording: boolean) => void
  loadFields: (id: number) => Promise<void>
  setValue: (id: number, name: string, value: string) => void
  autoFill: (ids?: number[]) => Promise<void>
  markReviewed: () => void
  exportAll: (ids?: number[]) => Promise<void>
  reset: () => void
}

const emptyDoc = (): FormDoc => ({
  fields: null,
  fieldsError: null,
  values: {},
  edited: [],
  fill: { status: 'idle' },
  reviewed: false,
  saved: { status: 'idle' },
})

const initial = {
  screen: 'choose' as const,
  selectedIds: [] as number[],
  activeId: null as number | null,
  mode: 'dictation' as FillMode,
  focusedField: null as string | null,
  recording: false,
  docs: {} as Record<number, FormDoc>,
}

// Remembering the last PDF is a convenience: full storage must not turn a written PDF into a failure
function rememberOutput(path: string) {
  useStore.getState().setPreviewPath(path)
  try {
    saveLastOutputPath(path)
  } catch {
    // Nothing to do: the PDF is saved either way
  }
}

// Bumped by reset() so answers from an abandoned incident are dropped when they arrive
let sessionEpoch = 0

export const useFillSession = create<FillSession>((set, get) => {
  // A form deleted from the library has no doc any more: late results for it are dropped
  const patchDoc = (id: number, patch: Partial<FormDoc>) =>
    set(state => (state.docs[id] ? { docs: { ...state.docs, [id]: { ...state.docs[id], ...patch } } } : state))

  return {
    ...initial,

    chooseForms: () => set({ screen: 'choose' }),
    cancelChoosing: () => set({ screen: 'fill' }),

    // Answers of a form that is removed are kept, in case it is picked again
    setSelection: ids => {
      const { selectedIds, activeId, docs, mode } = get()
      const added = ids.filter(id => !selectedIds.includes(id))
      const nextDocs = { ...docs }
      ids.forEach(id => (nextDocs[id] ??= emptyDoc()))
      set({
        docs: nextDocs,
        selectedIds: ids,
        screen: 'fill',
        focusedField: null,
        // A form added after an export still has to be filled in
        mode: mode === 'export' && added.some(id => docs[id]?.saved.status !== 'done') ? 'dictation' : mode,
        activeId: added[0] ?? (activeId !== null && ids.includes(activeId) ? activeId : ids[0] ?? null),
      })
      ids.forEach(id => void get().loadFields(id))
      // Forms added after an AI fill are filled from the same narrative (once: not when picked again)
      const alreadyFilled = selectedIds.some(id => docs[id]?.fill.status === 'done')
      const unfilled = added.filter(id => docs[id]?.fill.status !== 'done')
      if (alreadyFilled && unfilled.length && useStore.getState().narrativeText.trim()) void get().autoFill(unfilled)
    },

    setActive: id => set({ activeId: id, focusedField: null }),
    setMode: mode => set({ mode, focusedField: null }),
    focusField: focusedField => set({ focusedField }),
    setRecording: recording => set({ recording }),

    loadFields: async id => {
      if (get().docs[id]?.fields) return
      const epoch = sessionEpoch
      try {
        const fields = await fetchTemplateFields(id)
        if (epoch === sessionEpoch) patchDoc(id, { fields, fieldsError: null })
      } catch (e) {
        if (epoch === sessionEpoch) patchDoc(id, { fieldsError: (e as Error).message })
      }
    },

    // Any change sends the form back to review and makes its saved PDF out of date
    setValue: (id, name, value) => {
      const doc = get().docs[id]
      if (!doc) return
      patchDoc(id, {
        values: { ...doc.values, [name]: value },
        edited: doc.edited.includes(name) ? doc.edited : [...doc.edited, name],
        reviewed: false,
        saved: { status: 'idle' },
      })
    },

    // One form after another: local models answer one request at a time
    autoFill: async ids => {
      const { narrativeText, selectedLLM, language } = useStore.getState()
      const narrative = narrativeText.trim()
      const targets = ids ?? get().selectedIds
      if (!narrative || !targets.length) return
      const epoch = sessionEpoch
      targets.forEach(id => patchDoc(id, { fill: { status: 'waiting' } }))

      for (const id of targets) {
        if (epoch !== sessionEpoch) return
        if (!get().selectedIds.includes(id)) {
          patchDoc(id, { fill: { status: 'idle' } })
          continue
        }
        patchDoc(id, { fill: { status: 'running' } })
        try {
          const answers = await extractFormValues({
            template_id: id,
            input_text: narrative,
            provider: selectedLLM?.provider,
            model: selectedLLM?.model,
            language,
          })
          if (epoch !== sessionEpoch) return
          const doc = get().docs[id]
          if (!doc) continue
          const typed = Object.fromEntries(doc.edited.map(name => [name, doc.values[name] ?? '']))
          const values = { ...doc.values, ...answers, ...typed }
          const changed = Object.keys(values).some(name => values[name] !== doc.values[name])
          patchDoc(id, {
            values,
            fill: { status: 'done' },
            // Same answers as before: the review and the saved PDF still stand
            ...(changed && { reviewed: false, saved: { status: 'idle' as const } }),
          })
        } catch (e) {
          if (epoch !== sessionEpoch) return
          patchDoc(id, { fill: { status: 'failed', error: (e as Error).message } })
        }
      }
      // The narrative now lives in the answers, unless every form failed
      if (targets.some(id => get().docs[id]?.fill.status === 'done')) useStore.getState().markNarrativeFilled()
    },

    markReviewed: () => {
      const { activeId, selectedIds } = get()
      if (activeId === null) return
      patchDoc(activeId, { reviewed: true })
      const next = selectedIds.find(id => !get().docs[id]?.reviewed)
      set({ activeId: next ?? activeId, focusedField: null })
    },

    // One PDF per form. A form counts as saved only once the backend has written its file.
    exportAll: async ids => {
      const narrative = useStore.getState().narrativeText.trim()
      const targets = ids ?? get().selectedIds
      const epoch = sessionEpoch
      set({ mode: 'export', focusedField: null })
      targets.forEach(id => patchDoc(id, { saved: { status: 'waiting' } }))

      for (const id of targets) {
        if (epoch !== sessionEpoch) return
        const doc = get().docs[id]
        // Edited while it was waiting: its values are no longer the reviewed ones
        if (!doc || doc.saved.status !== 'waiting') continue
        patchDoc(id, { saved: { status: 'running' } })
        try {
          const result = await exportForm(id, doc.values, narrative)
          if (epoch !== sessionEpoch) return
          // Leave a form that was edited during the save as "not saved"
          if (get().docs[id]?.saved.status !== 'running') continue
          patchDoc(id, {
            saved: { status: 'done', path: result.output_pdf_path, warning: result.signing_warning },
          })
          rememberOutput(result.output_pdf_path)
        } catch (e) {
          if (epoch !== sessionEpoch) return
          patchDoc(id, { saved: { status: 'failed', error: (e as Error).message } })
        }
      }
    },

    reset: () => {
      sessionEpoch += 1
      set({ ...initial })
      useStore.getState().setNarrativeText('')
      useStore.getState().markNarrativeFilled()
    },
  }
})

// A template deleted from the library leaves the session too
useStore.subscribe(state => {
  const live = new Set(state.templates.map(template => template.id))
  const { selectedIds, activeId, docs } = useFillSession.getState()
  const known = Object.keys(docs).map(Number)
  if (known.every(id => live.has(id))) return
  const kept = selectedIds.filter(id => live.has(id))
  useFillSession.setState({
    // Ids are reused by the database, so a deleted form's answers must not wait for the next one
    docs: Object.fromEntries(known.filter(id => live.has(id)).map(id => [id, docs[id]!])),
    selectedIds: kept,
    activeId: activeId !== null && live.has(activeId) ? activeId : kept[0] ?? null,
    screen: kept.length ? useFillSession.getState().screen : 'choose',
  })
})

// --- Derived facts, kept as plain functions so screens agree on them ----------

// DOM id of a field's control in Manual, so the footer can jump to it
export const fieldInputId = (templateId: number, name: string) => `fill-${templateId}-${name}`

// "Off" is how an unticked checkbox or an unanswered radio group is stored.
// An unticked checkbox is an answer, so only the other kinds can be blank.
export function isBlank(value: string | undefined, type: FormField['type']): boolean {
  if (type === 'checkbox') return false
  return !value?.trim() || (type !== 'text' && value === 'Off')
}

export function blankFields(doc: FormDoc | undefined, requiredOnly = false): FormField[] {
  return (doc?.fields ?? []).filter(
    field => isBlank(doc?.values[field.name], field.type) && (!requiredOnly || field.required)
  )
}

export function hasAnswers(doc: FormDoc | undefined): boolean {
  return Object.values(doc?.values ?? {}).some(value => value.trim() && value !== 'Off')
}

export function isBusy(doc: FormDoc | undefined): boolean {
  return [doc?.fill.status, doc?.saved.status].some(s => s === 'waiting' || s === 'running')
}

/** Step shown in the tracker: 1 choose, 2 fill, 3 review, 4 export, 5 everything saved. */
export function currentStep(session: Pick<FillSession, 'screen' | 'selectedIds' | 'docs'>): number {
  const docs = session.selectedIds.map(id => session.docs[id])
  if (session.screen === 'choose' || !docs.length) return 1
  if (docs.every(doc => doc?.saved.status === 'done')) return 5
  if (docs.every(doc => doc?.reviewed)) return 4
  return docs.some(doc => hasAnswers(doc) || doc?.fill.status === 'done') ? 3 : 2
}

// Answers typed or extracted but not yet in a saved PDF (asked about before the window closes)
export function hasUnsavedAnswers(session: Pick<FillSession, 'selectedIds' | 'docs'>): boolean {
  return session.selectedIds.some(id => hasAnswers(session.docs[id]) && session.docs[id]?.saved.status !== 'done')
}
