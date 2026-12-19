import { useEffect, useState } from 'react'
import { Cloud, Cpu, Download, FolderOpen, Loader2 } from 'lucide-react'
import { Button } from './ui/button'
import { waitForBackend } from '../lib/api'
import { useStore } from '../store'

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function DesktopSetupModal({
  onClose,
  onOpenSettings,
}: {
  onClose: () => void
  onOpenSettings: () => void
}) {
  const refreshLLMModels = useStore(s => s.refreshLLMModels)
  const setSelectedLLM = useStore(s => s.setSelectedLLM)
  const [busy, setBusy] = useState<'download' | 'import' | null>(null)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<{
    status: string
    percent: number | null
    downloadedBytes: number
    totalBytes: number | null
  } | null>(null)

  useEffect(() => {
    const bridge = window.fireformDesktop
    if (!bridge) return
    return bridge.onModelProgress(next => {
      setProgress({
        status: next.status,
        percent: next.percent,
        downloadedBytes: next.downloadedBytes,
        totalBytes: next.totalBytes,
      })
      if (next.status === 'error' && next.detail) {
        setError(next.detail)
      }
    })
  }, [])

  const finishSetup = async (modelId?: string) => {
    await waitForBackend()
    await refreshLLMModels(true).catch(() => {})
    if (modelId) {
      setSelectedLLM({ provider: 'llama_cpp', model: modelId })
    }
    onClose()
  }

  const handleDownload = async () => {
    const bridge = window.fireformDesktop
    if (!bridge) return
    setBusy('download')
    setError('')
    const res = await bridge.downloadDefaultModel()
    if (!res.ok) {
      setError(res.error || 'Failed to download local AI model.')
      setBusy(null)
      return
    }
    await finishSetup(res.modelId)
    setBusy(null)
  }

  const handleImport = async () => {
    const bridge = window.fireformDesktop
    if (!bridge) return
    setBusy('import')
    setError('')
    const res = await bridge.importGgufModel()
    if (!res.ok) {
      if (res.error !== 'cancelled') {
        setError(res.error || 'Failed to import GGUF model.')
      }
      setBusy(null)
      return
    }
    await finishSetup(res.modelId)
    setBusy(null)
  }

  const statusText = (() => {
    if (!progress) return 'Starting…'
    if (progress.status === 'downloading') {
      const downloaded = formatBytes(progress.downloadedBytes)
      const total = progress.totalBytes ? ` / ${formatBytes(progress.totalBytes)}` : ''
      const pct = progress.percent !== null ? ` (${progress.percent}%)` : ''
      return `Downloading Qwen2.5-1.5B-Instruct: ${downloaded}${total}${pct}`
    }
    if (progress.status === 'verifying') return 'Verifying downloaded model…'
    if (progress.status === 'starting') return 'Starting local AI engine (llama.cpp)…'
    if (progress.status === 'ready') return 'Ready!'
    return 'Working…'
  })()

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="desktop-setup-title"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h2 id="desktop-setup-title" className="text-base font-semibold text-zinc-900">
              Set up FireForm Local AI
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              FireForm includes a built-in AI engine (<code className="font-mono">llama.cpp</code>)
              so no external installation is needed. Download the recommended offline model once,
              import a local <code className="font-mono">.gguf</code> file, or configure a cloud API.
            </p>
          </div>
        </div>

        {busy === 'download' && (
          <div className="mt-5 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-800">
              <span>{statusText}</span>
              {progress?.percent !== null && progress?.percent !== undefined && (
                <span className="font-mono text-zinc-500">{progress.percent}%</span>
              )}
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-200">
              <div
                className="h-full bg-zinc-900 transition-all duration-300"
                style={{ width: `${progress?.percent ?? 15}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleDownload()}
            className="flex w-full items-center justify-between rounded-xl border border-zinc-900 bg-zinc-900 px-4 py-3 text-left text-white transition hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center gap-3">
              {busy === 'download' ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              ) : (
                <Download className="h-4 w-4 shrink-0" />
              )}
              <div>
                <div className="text-sm font-medium">Download recommended model (Offline)</div>
                <div className="text-[11px] text-zinc-300">
                  Qwen2.5-1.5B-Instruct (Q4_K_M · ~1.0 GB, Apache-2.0, one-time download)
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleImport()}
            className="flex w-full items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left text-zinc-800 transition hover:bg-zinc-50 disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center gap-3">
              {busy === 'import' ? (
                <Loader2 className="h-4 w-4 animate-spin shrink-0 text-zinc-500" />
              ) : (
                <FolderOpen className="h-4 w-4 shrink-0 text-zinc-500" />
              )}
              <div>
                <div className="text-sm font-medium">Import local .gguf file</div>
                <div className="text-[11px] text-zinc-500">
                  Load a model file from a USB drive or local folder without internet
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              onClose()
              onOpenSettings()
            }}
            className="flex w-full items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left text-zinc-800 transition hover:bg-zinc-50 disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Cloud className="h-4 w-4 shrink-0 text-zinc-500" />
              <div>
                <div className="text-sm font-medium">Use a cloud AI provider instead</div>
                <div className="text-[11px] text-zinc-500">
                  Configure OpenAI, Gemini, or Anthropic in Settings (no local download)
                </div>
              </div>
            </div>
          </button>
        </div>

        <div className="mt-4 flex justify-end">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy !== null}>
            Skip for now
          </Button>
        </div>
      </div>
    </div>
  )
}
