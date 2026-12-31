import { useEffect, useState } from 'react'
import {
  Layers,
  FileText,
  History,
  Flame,
  Settings2,
  FileChartColumn,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react'
import { useStore, selectHasUnsavedWork } from './store'
import { waitForBackend, fetchTemplates, fetchLLMModels } from './lib/api'
import { Studio } from './features/studio/Studio'
import { TemplatesList } from './features/templates-list/TemplatesList'
import { LoadingScreen } from './components/LoadingScreen'
import { DesktopSetupModal } from './components/DesktopSetupModal'
import { Submissions } from './features/submissions/Submissions'
import { Reports } from './features/reports/Reports'
import { PdfPreviewer } from './components/PdfPreviewer'
import { Settings } from './features/settings/Settings'
import { cn } from './lib/utils'
import { useTranslation } from './lib/i18n'

const NAV_ITEMS = [
  { id: 'studio', label: 'Studio & Workspace', icon: Layers },
  { id: 'templatesList', label: 'Templates Library', icon: FileText },
  { id: 'submissions', label: 'Submissions & Analytics', icon: History },
  { id: 'reports', label: 'Reports', icon: FileChartColumn },
  { id: 'settings', label: 'Settings', icon: Settings2 },
] as const

export function App() {
  const { t } = useTranslation()
  const {
    activeTab,
    setActiveTab,
    modelDownload,
    modelDownloadController,
    notification,
    startModelDownload,
    cancelModelDownload,
    fillJob,
    dismissFillIndicator,
  } = useStore(s => ({
    activeTab: s.activeTab,
    setActiveTab: s.setActiveTab,
    modelDownload: s.modelDownload,
    modelDownloadController: s.modelDownloadController,
    notification: s.notification,
    startModelDownload: s.startModelDownload,
    cancelModelDownload: s.cancelModelDownload,
    fillJob: s.fillJob,
    dismissFillIndicator: s.dismissFillIndicator,
  }))

  const language = useStore(s => s.language)
  const [ready, setReady] = useState(false)
  const [showDesktopSetup, setShowDesktopSetup] = useState(false)
  const downloadProgress = modelDownload?.progress
  const downloadPercentage = downloadProgress?.completed != null && downloadProgress.total
    ? Math.min(100, Math.round((downloadProgress.completed / downloadProgress.total) * 100))
    : null

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  useEffect(() => {
    waitForBackend().then(async () => {
      // Load live templates before rendering so stale localStorage data never shows first
      try {
        const fetched = await fetchTemplates()
        useStore.getState().setTemplates(fetched)
      } catch {
        // Fallback handled by store
      }
      // Open Studio on the first template by default; null is reserved for "New Template"
      const { templates: loaded, activeTemplateId, setActiveTemplateId } = useStore.getState()
      if (activeTemplateId === null && loaded[0]) setActiveTemplateId(loaded[0].id)
      setReady(true)

      // Onboarding: check if bundled llama.cpp needs initial .gguf setup,
      // otherwise fall back to Ollama provisioning when running without bundled llama-server.
      try {
        const catalog = await fetchLLMModels()
        const anyAvailable = catalog.providers.some(p => p.available && p.models.length > 0)
        if (!anyAvailable && window.fireformDesktop) {
          const setup = await window.fireformDesktop.getSetupStatus()
          if (setup.hasLlamaBinary && setup.models.length === 0) {
            setShowDesktopSetup(true)
            return
          }
        }
        if (!window.fireformDesktop) {
          const ollamaProvider = catalog.providers.find(p => p.provider === 'ollama')
          const hasQwen = ollamaProvider?.models.some(m => m.name === 'qwen2.5:3b' && m.installed)
          if (!hasQwen) {
            void useStore.getState().startModelDownload('ollama', 'qwen2.5:3b')
          }
        }
      } catch {
        // Backend or LLM offline; onboarding can proceed later via Settings
      }
    })
  }, [])

  // Warn before a reload / window close drops unsaved Studio work. Electron cancels the unload
  // silently, so src/main shows the Leave/Stay dialog on 'will-prevent-unload'.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!selectHasUnsavedWork(useStore.getState())) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  if (!ready) return <LoadingScreen />

  return (
    <div className="flex flex-col h-screen w-screen bg-zinc-50 text-zinc-950 font-sans overflow-hidden select-none">
      {/* Top Application Header Bar */}
      <header className="h-12 border-b border-zinc-200 bg-white px-4 flex items-center justify-between gap-3 flex-shrink-0">
        {/* Left: App Title and Logo */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="w-6 h-6 rounded-md bg-zinc-900 text-white flex items-center justify-center font-bold text-xs shadow-xs">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <span className="text-sm font-bold tracking-tight text-zinc-900">FireForm</span>
          <span className="text-[11px] font-mono text-zinc-400 px-1.5 py-0.5 rounded bg-zinc-100">
            v1.1.3
          </span>
        </div>

        {/* Center: Top Navigation Links (Photo 2 Pill Style) */}
        <nav className="flex min-w-0 items-center gap-1 overflow-x-auto bg-zinc-100 p-1 rounded-lg border border-zinc-200 text-xs">
          {NAV_ITEMS.map(item => {
            const Icon = item.icon
            const isActive = activeTab === item.id || (item.id === 'studio' && activeTab === 'fillForm')
            const navLabel = t.nav[item.id as keyof typeof t.nav] || item.label
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={cn(
                  'px-3 py-1 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 select-none whitespace-nowrap shrink-0',
                  isActive
                    ? 'bg-white text-zinc-950 shadow-xs border border-zinc-200/80'
                    : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/50'
                )}
              >
                <Icon className={cn('w-3.5 h-3.5 shrink-0', isActive ? 'text-zinc-950' : 'text-zinc-500')} />
                {navLabel}
              </button>
            )
          })}
        </nav>

        {/* Right spacer to keep center navigation balanced */}
        <div className="hidden xl:block w-24 flex-shrink-0" aria-hidden="true" />
      </header>
      <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
      {fillJob && !fillJob.indicatorDismissed && (
        <div
          className="cursor-pointer rounded-xl border border-zinc-200 bg-white p-3 shadow-xl"
          role="status"
          aria-live="polite"
          onClick={() => {
            setActiveTab('studio')
            dismissFillIndicator()
          }}
        >
          <div className="flex items-start gap-2.5">
            {fillJob.status === 'running' ? (
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-zinc-700 motion-reduce:animate-none" />
            ) : fillJob.status === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-zinc-900">
                {fillJob.status === 'running'
                  ? `Filling ${fillJob.templateName}…`
                  : fillJob.status === 'success'
                    ? `${fillJob.templateName} filled`
                    : `Fill failed for ${fillJob.templateName}`}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                {fillJob.status === 'running'
                  ? 'Filling in the background. You can move across tabs.'
                  : fillJob.status === 'success'
                    ? 'Open Studio to view the filled document.'
                    : fillJob.error}
              </p>
            </div>
            {fillJob.status !== 'running' && (
              <button
                type="button"
                aria-label="Dismiss fill status"
                className="shrink-0 rounded-md p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                onClick={event => {
                  event.stopPropagation()
                  dismissFillIndicator()
                }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {fillJob.status === 'running' && (
            <progress className="mt-2 h-1.5 w-full" aria-label="Filling document" />
          )}
        </div>
      )}
      {modelDownload && modelDownload.status !== 'cancelled' && (
        <div
          className="cursor-pointer rounded-xl border border-zinc-200 bg-white p-3 shadow-xl"
          role="status"
          aria-live="polite"
          onClick={() => setActiveTab('settings')}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-zinc-900">
                {modelDownload.provider} · {modelDownload.model}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                {modelDownload.status === 'downloading'
                  ? modelDownload.progress?.status || 'Downloading model…'
                  : modelDownload.status === 'success'
                    ? `${modelDownload.model} installed`
                    : modelDownload.error}
              </p>
            </div>
            {modelDownload.status === 'downloading' && modelDownloadController && (
              <button
                type="button"
                className="shrink-0 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                onClick={event => {
                  event.stopPropagation()
                  void cancelModelDownload()
                }}
              >
                Cancel
              </button>
            )}
          </div>
          {modelDownload.status === 'downloading' && (
            <>
              <progress
                className="mt-2 h-1.5 w-full"
                value={downloadPercentage ?? undefined}
                max={100}
              />
              <p className="mt-1 text-right text-[10px] text-zinc-400">
                {downloadPercentage == null ? 'Downloading…' : `${downloadPercentage}%`}
              </p>
            </>
          )}
          {modelDownload.status === 'error' && (
            <button
              type="button"
              className="mt-2 rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-violet-700"
              onClick={event => {
                event.stopPropagation()
                void startModelDownload(modelDownload.provider, modelDownload.model)
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}
      </div>
      {notification && (
        <div
          className={cn(
            'absolute right-4 top-14 z-20 max-w-sm rounded-lg border px-3 py-2 text-xs font-medium shadow-lg',
            notification.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : notification.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-zinc-200 bg-zinc-50 text-zinc-700'
          )}
          role="status"
          aria-live="polite"
        >
          {notification.text}
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 flex overflow-hidden">
        {(activeTab === 'studio' || activeTab === 'fillForm' || activeTab === 'createTemplate') && (
          <Studio />
        )}
        {activeTab === 'templatesList' && (
          <div className="flex-1 overflow-auto p-6 bg-zinc-50">
            <div className="max-w-6xl mx-auto">
              <TemplatesList />
            </div>
          </div>
        )}
        {activeTab === 'submissions' && (
          <div className="flex-1 overflow-auto p-6 bg-zinc-50">
            <div className="max-w-6xl mx-auto">
              <Submissions />
            </div>
          </div>
        )}
        {activeTab === 'reports' && (
          <div className="flex-1 overflow-auto p-6 bg-zinc-50">
            <div className="max-w-6xl mx-auto">
              <Reports />
            </div>
          </div>
        )}
        {activeTab === 'pdfPreviewer' && <PdfPreviewer />}
        {activeTab === 'settings' && <Settings />}
      </main>
      {showDesktopSetup && (
        <DesktopSetupModal
          onClose={() => setShowDesktopSetup(false)}
          onOpenSettings={() => setActiveTab('settings')}
        />
      )}
    </div>
  )
}
