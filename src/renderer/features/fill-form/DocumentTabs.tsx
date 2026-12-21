import { AlertCircle, CheckCircle2, FileText, Loader2 } from 'lucide-react'
import { useEffect, type KeyboardEvent } from 'react'
import { cn } from '../../lib/utils'
import { useTranslation } from '../../lib/i18n'
import { isBusy, useFillSession, type FormDoc } from './session'

/** One tab per selected form. The active tab is white and joins the preview below it. */
export function DocumentTabs({ formNames }: { formNames: Record<number, string> }) {
  const { t } = useTranslation()
  const { selectedIds, activeId, docs, setActive } = useFillSession()

  // Tabs narrow to fit; with many forms the row scrolls sideways. Keep the active tab in sight.
  useEffect(() => {
    document.getElementById(`fill-tab-${activeId}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId])

  // Left and right arrows move between tabs, as in any tab list
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!move || activeId === null) return
    event.preventDefault()
    const count = selectedIds.length
    const next = selectedIds[(selectedIds.indexOf(activeId) + move + count) % count]!
    setActive(next)
    document.getElementById(`fill-tab-${next}`)?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label={t.fillForms.selectedForms}
      onKeyDown={onKeyDown}
      onWheel={event => (event.currentTarget.scrollLeft += event.deltaY)}
      className="flex items-end gap-1 px-3 overflow-x-auto [scrollbar-width:none] flex-shrink-0"
    >
      {selectedIds.map(id => {
        const active = id === activeId
        return (
          <button
            key={id}
            id={`fill-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            title={formNames[id]}
            onClick={() => setActive(id)}
            className={cn(
              'flex items-center gap-1.5 min-w-[110px] max-w-[220px] px-3 h-10 -mb-px text-sm rounded-t-lg border border-b-0',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500',
              active
                ? 'bg-white border-zinc-300 font-semibold text-zinc-900'
                : 'border-transparent font-medium text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900'
            )}
          >
            <TabIcon doc={docs[id]} active={active} />
            <span className="truncate">{formNames[id]}</span>
          </button>
        )
      })}
    </div>
  )
}

function TabIcon({ doc, active }: { doc: FormDoc | undefined; active: boolean }) {
  const { t } = useTranslation()
  const size = 'w-4 h-4 flex-shrink-0'
  if (isBusy(doc)) return <Loader2 className={cn(size, 'animate-spin text-blue-600')} aria-label={t.fillForms.working} />
  const alert = <AlertCircle className={cn(size, 'text-red-600')} aria-label={t.fillForms.needsAttention} />
  if (doc?.saved.status === 'failed') return alert
  if (doc?.reviewed) return <CheckCircle2 className={cn(size, 'text-green-700')} aria-label={t.fillForms.reviewed} />
  // A failed AI fill stops mattering once the form has been completed by hand and reviewed
  if (doc?.fill.status === 'failed') return alert
  return <FileText className={cn(size, active ? 'text-blue-600' : 'text-zinc-500')} aria-hidden />
}
