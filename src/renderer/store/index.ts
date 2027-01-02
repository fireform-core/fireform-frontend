import { create } from 'zustand'
import type { FieldRow, Template } from '../types'
import {
  fetchLLMModels,
  pullModel,
  type LLMModelChoice,
  type LLMModelsResponse,
  type LLMProviderName,
  type ModelProgress,
  type ReportFormat,
} from '../lib/api'
import { isUsable, reconcileChoice } from '../lib/llmModels'
import { createEmptyFieldRow } from '../lib/utils'
import {
  canStartFillJob,
  completeFillJob,
  createFillJob,
  failFillJob,
  shouldApplyFillResult,
  type FillJob,
} from './fillJob'
import { saveLastOutputPath } from '../lib/storage'
import {
  loadTemplates,
  saveTemplates,
  loadLastOutputPath,
  loadSelectedLLM,
  loadPinnedLLMModels,
  savePinnedLLMModels,
  saveSelectedLLM,
  type PinnedLLMModels,
  loadLanguage,
  saveLanguage,
  type SupportedLanguage,
} from '../lib/storage'

export interface ModelDownloadState {
  provider: string
  model: string
  previousSelection: LLMModelChoice | null
  status: 'downloading' | 'success' | 'error' | 'cancelled'
  progress: ModelProgress | null
  error: string
}

export type { FillJob } from './fillJob'

export interface AppNotification {
  text: string
  type: 'success' | 'error' | 'info'
}

// Report job requested from the Reports tab. Memory only, so leaving the tab and coming
// back resumes polling GET /reports/{id} instead of losing the job.
export interface ActiveReport {
  reportId: string
  format: ReportFormat
  periodLabel: string
  // Used to name the downloaded file, e.g. "FireForm_Quarterly_2026-Q3"
  fileStem: string
  startedAt: number
}

// Unsaved Studio Builder draft. Memory only (never localStorage) so it survives tab switches.
export interface StudioDraft {
  mode: 'builder' | 'filler'
  templateName: string
  templateNameEdited: boolean
  templateDescription: string
  fieldRows: FieldRow[]
  selectedFile: File | null
  uploadedPdfPath: string | null
  // Template the draft was seeded from; Studio only re-seeds when the active id differs
  seededTemplateId: number | null
  // Rows edited by the user (only then are `fields` sent; Studio's flat dict is lossy)
  fieldsEdited: boolean
  // PDF uploaded / made fillable since seeding; PUT can't replace a template's PDF
  pdfChanged: boolean
  descriptionEdited: boolean
}

function createEmptyStudioDraft(mode: StudioDraft['mode'] = 'filler'): StudioDraft {
  return {
    mode,
    templateName: '',
    templateNameEdited: false,
    templateDescription: '',
    fieldRows: [createEmptyFieldRow()],
    selectedFile: null,
    uploadedPdfPath: null,
    seededTemplateId: null,
    fieldsEdited: false,
    pdfChanged: false,
    descriptionEdited: false,
  }
}

let llmCatalogRefresh: Promise<LLMModelsResponse> | null = null
let queuedLLMCatalogRefresh: Promise<LLMModelsResponse> | null = null

interface AppStore {
  templates: Template[]
  selectedFillIds: number[]
  activeTab: string
  previewPath: string
  activeTemplateId: number | null
  selectedFieldId: string | null
  narrativeText: string
  // Narrative edited since the last successful fill
  narrativeDirty: boolean
  studioDraft: StudioDraft
  selectedLLM: LLMModelChoice | null
  llmCatalog: LLMModelsResponse | null
  pinnedLLMModels: PinnedLLMModels
  modelDownload: ModelDownloadState | null
  modelDownloadController: AbortController | null
  notification: AppNotification | null
  activeReport: ActiveReport | null
  fillJob: FillJob | null
  language: SupportedLanguage
  setLanguage: (language: SupportedLanguage) => void

  setTemplates: (templates: Template[]) => void
  upsertTemplate: (template: Template) => void
  removeTemplate: (id: number) => void
  toggleFillSelection: (id: number) => void
  addFillSelection: (id: number) => void
  setActiveTab: (tab: string) => void
  setPreviewPath: (path: string) => void
  setActiveTemplateId: (id: number | null) => void
  setSelectedFieldId: (key: string | null) => void
  setNarrativeText: (text: string | ((prev: string) => string)) => void
  markNarrativeFilled: () => void
  setStudioDraft: (patch: Partial<StudioDraft>) => void
  setStudioFieldRows: (rows: FieldRow[] | ((prev: FieldRow[]) => FieldRow[])) => void
  resetStudioDraft: () => void
  setSelectedLLM: (selection: LLMModelChoice | null) => void
  setPinnedLLMModels: (provider: LLMProviderName, models: string[]) => void
  refreshLLMModels: (afterCurrent?: boolean) => Promise<LLMModelsResponse>
  startModelDownload: (provider: string, model: string) => Promise<void>
  cancelModelDownload: () => Promise<void>
  notify: (notification: AppNotification) => void
  clearNotification: () => void
  setActiveReport: (report: ActiveReport | null) => void
  startFillJob: (templateId: number, templateName: string, narrativeText: string) => number | null
  completeFillJob: (id: number, outputPath: string) => void
  failFillJob: (id: number, error: string) => void
  dismissFillIndicator: () => void
  clearFillResult: () => void
}

export {
  selectStudioDraftDirty,
  selectHasUnsavedWork,
  selectStudioDiscardDirty,
} from './selectors'

export const useStore = create<AppStore>((set, get) => ({
  templates: loadTemplates(),
  selectedFillIds: [],
  activeTab: 'studio',
  previewPath: loadLastOutputPath() || '',
  activeTemplateId: null,
  selectedFieldId: null,
  // Studio narrative: kept in memory only (may contain incident PII), survives tab switches
  narrativeText: '',
  narrativeDirty: false,
  studioDraft: createEmptyStudioDraft(),
  selectedLLM: loadSelectedLLM(),
  llmCatalog: null,
  pinnedLLMModels: loadPinnedLLMModels(),
  modelDownload: null,
  modelDownloadController: null,
  notification: null,
  activeReport: null,
  fillJob: null,
  language: loadLanguage(),
  setLanguage: (language: SupportedLanguage) => {
    saveLanguage(language)
    set({ language })
  },

  setTemplates: (templates) => {
    saveTemplates(templates)
    const liveIds = new Set(templates.map(t => t.id))
    const selectedFillIds = get().selectedFillIds.filter(id => liveIds.has(id))
    set({ templates, selectedFillIds })
  },

  upsertTemplate: (template) => {
    const normalized: Template = {
      id: template.id,
      name: template.name || '',
      description: template.description || '',
      pdf_path: template.pdf_path || '',
      fields: template.fields || {},
      field_count: template.field_count,
    }

    const templates = get().templates
    const index = templates.findIndex(t => t.id === normalized.id)
    const updated =
      index >= 0
        ? templates.map((t, i) => (i === index ? normalized : t))
        : [normalized, ...templates]
    saveTemplates(updated)
    set({ templates: updated })
  },

  removeTemplate: (id) => {
    const templates = get().templates.filter(t => t.id !== id)
    const selectedFillIds = get().selectedFillIds.filter(i => i !== id)
    saveTemplates(templates)
    set({ templates, selectedFillIds })
    // Deleting the template Studio is editing also drops its draft (the delete was confirmed)
    if (get().activeTemplateId === id || get().studioDraft.seededTemplateId === id) {
      get().resetStudioDraft()
      set({ activeTemplateId: null })
    }
  },

  toggleFillSelection: (id) => {
    const current = get().selectedFillIds
    set({
      selectedFillIds: current.includes(id)
        ? current.filter(i => i !== id)
        : [...current, id],
    })
  },

  addFillSelection: (id) => {
    const current = get().selectedFillIds
    if (!current.includes(id)) set({ selectedFillIds: [...current, id] })
  },

  setActiveTab: (activeTab) => set({ activeTab }),
  setPreviewPath: (previewPath) => set({ previewPath }),
  setActiveTemplateId: (activeTemplateId) => set({ activeTemplateId }),
  setSelectedFieldId: (selectedFieldId) => set({ selectedFieldId }),
  setNarrativeText: (text) =>
    set(state => ({
      narrativeText: typeof text === 'function' ? text(state.narrativeText) : text,
      narrativeDirty: true,
    })),
  markNarrativeFilled: () => set({ narrativeDirty: false }),
  setStudioDraft: (patch) => set(state => ({ studioDraft: { ...state.studioDraft, ...patch } })),
  setStudioFieldRows: (rows) =>
    set(state => ({
      studioDraft: {
        ...state.studioDraft,
        fieldRows: typeof rows === 'function' ? rows(state.studioDraft.fieldRows) : rows,
      },
    })),
  // Discard the draft; keeps the Builder/Filler mode the user is in
  resetStudioDraft: () =>
    set(state => ({
      selectedFieldId: null,
      studioDraft: createEmptyStudioDraft(state.studioDraft.mode),
    })),
  setSelectedLLM: (selectedLLM) => {
    saveSelectedLLM(selectedLLM)
    set({ selectedLLM })
  },
  setPinnedLLMModels: (provider, models) => {
    const pinnedLLMModels = { ...get().pinnedLLMModels, [provider]: [...new Set(models)] }
    savePinnedLLMModels(pinnedLLMModels)
    set({ pinnedLLMModels })
  },
  refreshLLMModels: (afterCurrent = false) => {
    if (llmCatalogRefresh) {
      if (!afterCurrent) return llmCatalogRefresh
      if (!queuedLLMCatalogRefresh) {
        const currentRefresh = llmCatalogRefresh
        queuedLLMCatalogRefresh = currentRefresh
          .then(
            () => get().refreshLLMModels(),
            () => get().refreshLLMModels()
          )
          .finally(() => {
            queuedLLMCatalogRefresh = null
          })
      }
      return queuedLLMCatalogRefresh
    }

    llmCatalogRefresh = fetchLLMModels(true)
      .then(async rawCatalog => {
        let catalog = rawCatalog
        if (window.fireformDesktop) {
          try {
            const desktopCatalog = await window.fireformDesktop.listLlamaModels()
            const existingLlama = catalog.providers.find(p => p.provider === 'llama_cpp')
            const mergedModels = desktopCatalog.installed.map(m => ({
              name: m.id,
              size_gb: m.sizeGb,
              quantization: m.quantization,
              loaded: m.active,
              installed: true,
            }))
            const downloadable = desktopCatalog.downloadable.map(d => ({
              name: d.id,
              installed: false as const,
            }))
            const desktopIds = new Set(mergedModels.map(m => m.name))
            const backendOnlyModels = (existingLlama?.models ?? [])
              .filter(m => !desktopIds.has(m.name))
              .map(m => ({ ...m, installed: true }))
            const combinedModels = [...mergedModels, ...backendOnlyModels]
            const nextLlama = existingLlama
              ? {
                  ...existingLlama,
                  available: existingLlama.available || combinedModels.length > 0 || downloadable.length > 0,
                  models: combinedModels,
                  downloadable,
                }
              : {
                  provider: 'llama_cpp',
                  available: mergedModels.length > 0 || downloadable.length > 0,
                  default_model: mergedModels[0]?.name ?? null,
                  detail: mergedModels.length ? null : 'Download or import a .gguf model to use llama.cpp locally.',
                  models: mergedModels,
                  downloadable,
                }
            catalog = {
              ...catalog,
              providers: existingLlama
                ? catalog.providers.map(p => (p.provider === 'llama_cpp' ? nextLlama : p))
                : [...catalog.providers, nextLlama],
            }
          } catch {
            // Keep backend catalog if desktop IPC is unavailable
          }
        }
        const selected = get().selectedLLM
        const nextSelection = reconcileChoice(catalog, selected)
        const selectedProvider = selected
          ? catalog.providers.find(provider => provider.provider === selected.provider)
          : undefined
        const selectionDisappeared = Boolean(selected && !isUsable(selectedProvider, selected.model))
        const selectionChanged = selected?.provider !== nextSelection?.provider
          || selected?.model !== nextSelection?.model
        if (selectionChanged) saveSelectedLLM(nextSelection)

        const currentPinned = get().pinnedLLMModels
        const nextPinned: PinnedLLMModels = {}
        for (const provider of catalog.providers) {
          if (!['ollama', 'llama_cpp', 'gemini', 'openai', 'anthropic', 'custom'].includes(provider.provider)) continue
          const name = provider.provider as LLMProviderName
          const availableModels = new Set([
            ...provider.models.map(model => model.name),
            ...(provider.downloadable || []).map(model => model.name),
          ])
          const pinned = (currentPinned[name] || []).filter(model => availableModels.has(model))
          if (pinned.length) nextPinned[name] = pinned
        }
        if (JSON.stringify(currentPinned) !== JSON.stringify(nextPinned)) savePinnedLLMModels(nextPinned)
        set({
          llmCatalog: catalog,
          selectedLLM: nextSelection,
          pinnedLLMModels: nextPinned,
          ...(selectionDisappeared
            ? {
              notification: {
                text: nextSelection
                  ? `${selected?.provider} · ${selected?.model} is no longer available. Switched to ${nextSelection.provider} · ${nextSelection.model}.`
                  : `${selected?.provider} · ${selected?.model} is no longer available. Choose another model in Settings.`,
                type: 'error' as const,
              },
            }
            : {}),
        })
        return catalog
      })
      .finally(() => {
        llmCatalogRefresh = null
      })
    return llmCatalogRefresh
  },
  startModelDownload: async (provider, model) => {
    if (get().modelDownload?.status === 'downloading') return

    const previousSelection = get().selectedLLM
    const controller = new AbortController()
    set({
      modelDownloadController: controller,
      modelDownload: {
        provider,
        model,
        previousSelection,
        status: 'downloading',
        progress: null,
        error: '',
      },
    })

    try {
      if (provider === 'llama_cpp' && window.fireformDesktop) {
        const unsubscribe = window.fireformDesktop.onModelProgress(next => {
          set(state => ({
            modelDownload: state.modelDownload
              ? {
                  ...state.modelDownload,
                  progress: {
                    status: next.status,
                    completed: next.downloadedBytes,
                    total: next.totalBytes ?? undefined,
                  },
                }
              : state.modelDownload,
          }))
        })
        try {
          const result = await window.fireformDesktop.downloadGgufModel(model)
          if (!result.ok) {
            if (controller.signal.aborted || result.error === 'Download cancelled') {
              throw new DOMException('Aborted', 'AbortError')
            }
            throw new Error(result.error || `Failed to download ${model}.`)
          }
        } finally {
          unsubscribe()
        }
      } else {
        await pullModel(model, progress => {
          set(state => ({
            modelDownload: state.modelDownload
              ? { ...state.modelDownload, progress }
              : state.modelDownload,
          }))
        }, controller.signal)
      }
      if (get().modelDownloadController !== controller) return
      set({ modelDownloadController: null })
      const refreshed = await get().refreshLLMModels(true)
      const installed = refreshed.providers
        .find(item => item.provider === provider)
        ?.models.some(item => item.name === model && item.installed === true)
      if (!installed) throw new Error(`${model} completed downloading but is not listed as installed.`)

      saveSelectedLLM({ provider, model })
      set({
        selectedLLM: { provider, model },
        modelDownload: {
          provider,
          model,
          previousSelection,
          status: 'success',
          progress: { status: 'success' },
          error: '',
        },
        modelDownloadController: null,
        notification: { text: `${model} installed`, type: 'success' },
      })
      setTimeout(() => set({ notification: null }), 5000)
      setTimeout(() => set(state => (
        state.modelDownload?.model === model && state.modelDownload.status === 'success'
          ? { modelDownload: null }
          : state
      )), 5000)
    } catch (error) {
      if (controller.signal.aborted) {
        const current = get().modelDownload
        if (current?.status === 'downloading' && get().modelDownloadController === controller) {
          set({
            modelDownloadController: null,
            modelDownload: { ...current, status: 'cancelled', progress: null, error: '' },
          })
          try {
            await get().refreshLLMModels(true)
          } catch (refreshError) {
            const detail = refreshError instanceof Error ? refreshError.message : 'Unknown error.'
            get().notify({
              text: `Download cancelled. The model list could not be refreshed: ${detail}`,
              type: 'info',
            })
          }
        }
        return
      }
      const message = error instanceof Error ? error.message : 'Model download failed.'
      set({
        modelDownloadController: null,
        modelDownload: {
          provider,
          model,
          previousSelection,
          status: 'error',
          progress: null,
          error: message,
        },
        notification: { text: message, type: 'error' },
      })
      setTimeout(() => set({ notification: null }), 7000)
      setTimeout(() => set(state => (
        state.modelDownload?.model === model && state.modelDownload.status === 'error'
          ? { modelDownload: null }
          : state
      )), 7000)
    }
  },
  cancelModelDownload: async () => {
    const current = get().modelDownload
    const controller = get().modelDownloadController
    if (current?.status !== 'downloading' || !controller) return

    set({
      modelDownloadController: null,
      modelDownload: { ...current, status: 'cancelled', progress: null, error: '' },
    })
    controller.abort()
    if (current.provider === 'llama_cpp' && window.fireformDesktop) {
      void window.fireformDesktop.cancelGgufDownload()
    }
    get().notify({ text: 'Download cancelled', type: 'info' })
    try {
      await get().refreshLLMModels(true)
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Unknown error.'
      get().notify({
        text: `Download cancelled. The model list could not be refreshed: ${detail}`,
        type: 'info',
      })
    }
  },
  notify: notification => {
    set({ notification })
    setTimeout(() => set(state => (
      state.notification === notification ? { notification: null } : state
    )), 5000)
  },
  clearNotification: () => set({ notification: null }),
  setActiveReport: (activeReport) => set({ activeReport }),
  startFillJob: (templateId, templateName, narrativeText) => {
    const current = get().fillJob
    if (!canStartFillJob(current)) return null
    const id = (current?.id ?? 0) + 1
    set({ fillJob: createFillJob(id, templateId, templateName, narrativeText, Date.now()) })
    return id
  },
  completeFillJob: (id, outputPath) => {
    const job = completeFillJob(get().fillJob, id, outputPath, Date.now())
    if (!job) return
    // Only apply to Studio when its own template is still active. Otherwise
    // keep the result on the job; reopening that template shows it again.
    if (shouldApplyFillResult(job, get().activeTemplateId)) {
      saveLastOutputPath(outputPath)
      set(state => ({
        fillJob: job,
        previewPath: outputPath,
        studioDraft: { ...state.studioDraft, uploadedPdfPath: outputPath },
        // Edited while filling means the narrative is dirty again.
        narrativeDirty: state.narrativeText.trim() !== job.narrativeText.trim(),
      }))
    } else {
      set({ fillJob: job })
    }
  },
  failFillJob: (id, error) => {
    const job = failFillJob(get().fillJob, id, error, Date.now())
    if (job) set({ fillJob: job })
  },
  dismissFillIndicator: () =>
    set(state => ({
      fillJob: state.fillJob ? { ...state.fillJob, indicatorDismissed: true } : null,
    })),
  // A new upload or fillable PDF replaces the old result; a running job stays.
  clearFillResult: () =>
    set(state => ({ fillJob: state.fillJob?.status === 'running' ? state.fillJob : null })),
}))
