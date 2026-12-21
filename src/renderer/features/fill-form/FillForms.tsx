import { Mic, PenLine } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { cn } from '../../lib/utils'
import { useTranslation } from '../../lib/i18n'
import { useStore } from '../../store'
import { DictationPanel } from './DictationPanel'
import { DocumentTabs } from './DocumentTabs'
import { ExportPanel } from './ExportPanel'
import { FormPicker } from './FormPicker'
import { ManualPanel } from './ManualPanel'
import { PdfPreview } from './PdfPreview'
import { ReviewBar } from './ReviewBar'
import { StepTracker } from './StepTracker'
import { currentStep, isBusy, useFillSession, type FillMode } from './session'

/**
 * Fill Forms: choose the forms for an incident, then fill, review and export them
 * in one workspace. Templates themselves are built in Studio.
 */
export function FillForms() {
  const session = useFillSession()
  const choosing = session.screen === 'choose' || session.activeId === null

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-white">
      <StepTracker step={currentStep(session)} />
      {choosing ? <FormPicker /> : <Workspace />}
    </div>
  )
}

function Workspace() {
  const { t } = useTranslation()
  const templates = useStore(s => s.templates)
  const { selectedIds, activeId, docs, mode, focusedField, recording, setMode, chooseForms } = useFillSession()
  if (activeId === null) return null

  const formNames = Object.fromEntries(
    templates.map(template => [template.id, template.name || t.fillForms.untitled])
  )
  const active = docs[activeId]
  const busy = selectedIds.some(id => isBusy(docs[id]))
  // Answers are locked while their PDFs are being written
  const saving = selectedIds.some(id => ['waiting', 'running'].includes(docs[id]?.saved.status ?? ''))
  const highlight = active?.fields?.find(field => field.name === focusedField)?.boxes ?? []

  return (
    <>
      <div className="flex-1 min-h-0 flex">
        {/* Entry pane: dictation, the field list, or the export results */}
        <section className="w-[41%] min-w-[320px] max-w-[600px] flex flex-col border-r border-zinc-200">
          <div className="p-4 pb-0">
            <ModeSwitch mode={mode} disabled={recording || saving} onChange={setMode} />
          </div>
          {/* Keyed so a different form's field list starts at the top */}
          <div key={mode === 'manual' ? activeId : mode} className="flex-1 min-h-0 overflow-y-auto p-4">
            {mode === 'dictation' && <DictationPanel formNames={formNames} />}
            {mode === 'manual' && <ManualPanel templateId={activeId} formName={formNames[activeId] ?? ''} />}
            {mode === 'export' && <ExportPanel formNames={formNames} />}
          </div>
        </section>

        {/* The selected forms, one tab each, shown as they will be exported */}
        <section className="flex-1 min-w-0 flex flex-col bg-zinc-100">
          <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-zinc-900">
              {t.fillForms.selectedForms}
              <span className="rounded-md bg-zinc-200 px-1.5 py-0.5 text-xs text-zinc-700">{selectedIds.length}</span>
            </h2>
            <Button variant="outline" size="lg" className="px-3" disabled={recording || busy} onClick={chooseForms}>
              {t.fillForms.changeForms}
            </Button>
          </div>
          <DocumentTabs formNames={formNames} />
          <PdfPreview key={activeId} templateId={activeId} values={active?.values ?? NO_VALUES} highlight={highlight} />
        </section>
      </div>
      <ReviewBar />
    </>
  )
}

// One object for "no answers yet", so the preview is not reloaded on every render
const NO_VALUES = {}

interface ModeSwitchProps {
  mode: FillMode
  disabled: boolean
  onChange: (mode: FillMode) => void
}

function ModeSwitch({ mode, disabled, onChange }: ModeSwitchProps) {
  const { t } = useTranslation()
  const options = [
    { id: 'dictation', label: t.fillForms.dictation, icon: Mic },
    { id: 'manual', label: t.fillForms.manual, icon: PenLine },
  ] as const

  return (
    <div
      role="group"
      aria-label={t.fillForms.entryMode}
      className="grid grid-cols-2 gap-1 p-1 rounded-xl border border-zinc-200 bg-zinc-100"
    >
      {options.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={mode === id}
          disabled={disabled && mode !== id}
          onClick={() => onChange(id)}
          className={cn(
            'h-10 flex items-center justify-center gap-2 rounded-lg text-base font-medium transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50',
            mode === id ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600 hover:text-zinc-900'
          )}
        >
          <Icon className="w-4 h-4" />
          {label}
        </button>
      ))}
    </div>
  )
}
