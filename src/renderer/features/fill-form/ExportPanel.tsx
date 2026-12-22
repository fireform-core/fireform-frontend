import { AlertCircle, AlertTriangle, CheckCircle2, Clock, Loader2 } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { useTranslation } from '../../lib/i18n'
import { useStore } from '../../store'
import { useFillSession } from './session'

/** What happened to each form's PDF: saved, still saving or failed, one row per form. */
export function ExportPanel({ formNames }: { formNames: Record<number, string> }) {
  const { t } = useTranslation()
  const { selectedIds, docs, exportAll } = useFillSession()
  const setActiveTab = useStore(s => s.setActiveTab)
  const setPreviewPath = useStore(s => s.setPreviewPath)

  const failed = selectedIds.filter(id => docs[id]?.saved.status === 'failed')
  const openPdf = (path: string) => {
    setPreviewPath(path)
    setActiveTab('pdfPreviewer')
  }

  return (
    <div>
      <h2 className="text-[17px] font-semibold text-zinc-900">{t.fillForms.exportTitle}</h2>
      <p className="text-[13px] text-zinc-600 mb-3">{t.fillForms.exportSubtitle}</p>

      <ul className="space-y-2" aria-live="polite">
        {selectedIds.map(id => {
          const saved = docs[id]?.saved ?? { status: 'idle' }
          return (
            <li key={id} className="rounded-lg border border-zinc-200 bg-white p-3">
              <div className="flex items-center gap-2">
                <StatusIcon status={saved.status} />
                <span className="flex-1 min-w-0 truncate text-[15px] font-medium text-zinc-900" title={formNames[id]}>
                  {formNames[id]}
                </span>
                {saved.status === 'done' && saved.path && (
                  <Button variant="outline" size="sm" onClick={() => openPdf(saved.path!)}>
                    {t.fillForms.openPdf}
                  </Button>
                )}
                {saved.status === 'failed' && (
                  <Button variant="outline" size="sm" onClick={() => void exportAll([id])}>
                    {t.fillForms.retry}
                  </Button>
                )}
              </div>
              <p className="mt-1 text-[13px] text-zinc-600 break-words select-text">
                {saved.status === 'done' && saved.path}
                {saved.status === 'failed' && <span className="text-red-700">{saved.error}</span>}
                {saved.status === 'running' && t.fillForms.saving}
                {saved.status === 'waiting' && t.fillForms.waiting}
                {saved.status === 'idle' && t.fillForms.notSaved}
              </p>
              {saved.status === 'done' && saved.warning && (
                <p className="mt-1.5 flex gap-1.5 text-[13px] text-amber-800">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-px" />
                  {t.fillForms.signingWarning} {saved.warning}
                </p>
              )}
            </li>
          )
        })}
      </ul>

      {failed.length > 1 && (
        <Button variant="outline" className="mt-3" onClick={() => void exportAll(failed)}>
          {t.fillForms.retryFailed}
        </Button>
      )}
    </div>
  )
}

function StatusIcon({ status }: { status: string }) {
  const size = 'w-5 h-5 flex-shrink-0'
  if (status === 'done') return <CheckCircle2 className={`${size} text-green-700`} />
  if (status === 'failed') return <AlertCircle className={`${size} text-red-600`} />
  if (status === 'running') return <Loader2 className={`${size} animate-spin text-blue-600`} />
  return <Clock className={`${size} text-zinc-400`} />
}
