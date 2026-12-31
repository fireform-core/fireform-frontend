import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '../../components/ui/button'
import type { DesktopLogId, FireFormDesktopBridge } from '../../env'
import { useTranslation } from '../../lib/i18n'
import { cn } from '../../lib/utils'

export function LogsPanel({ bridge }: { bridge: FireFormDesktopBridge }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [logId, setLogId] = useState<DesktopLogId>('app')
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(false)
  const [readFailed, setReadFailed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState<'done' | 'failed' | null>(null)
  const latestRead = useRef(0)
  const boxRef = useRef<HTMLPreElement>(null)

  // The newest lines are at the bottom, so start there.
  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight
  }, [text, open])

  async function load(id: DesktopLogId) {
    const read = ++latestRead.current
    setLoading(true)
    const result = await bridge.readLog(id)
    // Ignore a slow answer for a log the user has already switched away from.
    if (read !== latestRead.current) return
    setText(result.text ?? '')
    setReadFailed(!result.ok)
    setLoading(false)
  }

  function toggle() {
    setOpen(!open)
    if (!open) void load(logId)
  }

  function pick(id: DesktopLogId) {
    setLogId(id)
    void load(id)
  }

  async function save() {
    setExporting(true)
    const result = await bridge.exportLogs()
    setExporting(false)
    if (result.error === 'cancelled') return
    setConfirming(false)
    setExported(result.ok ? 'done' : 'failed')
  }

  return (
    <div className="py-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-6">
        <div className="min-w-0">
          <span className="text-sm font-medium text-zinc-800">{t.settings.logs}</span>
          <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{t.settings.logsDesc}</p>
        </div>
        <div className="flex flex-shrink-0 justify-end gap-2">
          <Button type="button" variant="outline" aria-expanded={open} onClick={toggle}>
            {open ? t.settings.hideLogs : t.settings.showLogs}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={confirming}
            onClick={() => {
              setExported(null)
              setConfirming(true)
            }}
          >
            {t.settings.logExport}
          </Button>
        </div>
      </div>

      {confirming && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3" role="alert">
          <p className="text-xs text-amber-800">{t.settings.logExportWarning}</p>
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={exporting} onClick={() => setConfirming(false)}>
              {t.settings.logExportCancel}
            </Button>
            <Button type="button" disabled={exporting} onClick={() => void save()}>
              {t.settings.logExportContinue}
            </Button>
          </div>
        </div>
      )}
      {exported && (
        <p
          className={cn('mt-3 text-xs', exported === 'done' ? 'text-emerald-700' : 'text-red-600')}
          role="status"
        >
          {exported === 'done' ? t.settings.logExportDone : t.settings.logExportFailed}
        </p>
      )}

      {open && (
        <div className="mt-3">
          <div className="flex items-center gap-2">
            <select
              aria-label={t.settings.logPicker}
              value={logId}
              onChange={event => pick(event.target.value as DesktopLogId)}
              className="bg-white border border-zinc-200 rounded-lg px-3 py-1.5 text-xs text-zinc-800 focus:outline-none focus:border-zinc-400"
            >
              <option value="app">{t.settings.logApp}</option>
              <option value="backend">{t.settings.logBackend}</option>
              <option value="llm">{t.settings.logLlm}</option>
            </select>
            <Button type="button" variant="outline" disabled={loading} onClick={() => void load(logId)}>
              <RefreshCw className={cn('w-3 h-3 mr-1.5', loading && 'animate-spin')} />
              {t.settings.logRefresh}
            </Button>
          </div>
          <pre
            ref={boxRef}
            tabIndex={0}
            className="mt-2 h-64 overflow-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-[11px] leading-relaxed text-zinc-700 whitespace-pre-wrap break-words"
          >
            {readFailed ? t.settings.logReadFailed : text || (loading ? '' : t.settings.logEmpty)}
          </pre>
        </div>
      )}
    </div>
  )
}
