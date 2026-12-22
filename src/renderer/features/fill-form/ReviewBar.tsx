import { Button } from '../../components/ui/button'
import { countText } from '../../lib/utils'
import { useTranslation } from '../../lib/i18n'
import { blankFields, currentStep, fieldInputId, isBusy, useFillSession } from './session'

const linkStyle = 'ml-2 font-semibold text-blue-700 hover:underline cursor-pointer'

/** The footer: how far the review is, and the one next thing to do. */
export function ReviewBar() {
  const { t } = useTranslation()
  const session = useFillSession()
  const { selectedIds, activeId, docs, mode } = session
  if (activeId === null) return null

  const step = currentStep(session)
  const active = docs[activeId]
  const unreviewed = selectedIds.filter(id => !docs[id]?.reviewed)
  const reviewedText = t.fillForms.reviewedCount
    .replace('{done}', String(selectedIds.length - unreviewed.length))
    .replace('{total}', String(selectedIds.length))
  const requiredBlank = blankFields(active, true)
  const blank = blankFields(active)
  const busy = selectedIds.some(id => isBusy(docs[id]))
  // A retry after a failed save leaves the PDFs that were saved alone
  const unsaved = selectedIds.filter(id => docs[id]?.saved.status !== 'done')

  // Open Manual on the first blank field of the form being shown
  const goToBlank = (name: string) => {
    session.setMode('manual')
    setTimeout(() => document.getElementById(fieldInputId(activeId, name))?.focus(), 0)
  }

  let message = <>{reviewedText}</>
  if (step === 5) {
    message = <>{countText(selectedIds.length, t.fillForms.savedOne, t.fillForms.savedMany)}</>
  } else if (step === 2 && mode === 'dictation') {
    message = <>{t.fillForms.dictationHint}</>
  } else if (!active?.reviewed && requiredBlank.length) {
    message = (
      <span className="text-red-700">
        {countText(requiredBlank.length, t.fillForms.requiredBlankOne, t.fillForms.requiredBlankMany)}
        <button type="button" className={linkStyle} onClick={() => goToBlank(requiredBlank[0]!.name)}>
          {t.fillForms.goToFirst}
        </button>
      </span>
    )
  } else if (!active?.reviewed && blank.length) {
    message = (
      <>
        {reviewedText}
        <span className="text-zinc-500">
          {' · '}
          {countText(blank.length, t.fillForms.optionalBlankOne, t.fillForms.optionalBlankMany)}
        </span>
        <button type="button" className={linkStyle} onClick={() => goToBlank(blank[0]!.name)}>
          {t.fillForms.goToFirst}
        </button>
      </>
    )
  }

  let action = null
  if (step === 5) {
    action = (
      <Button variant="outline" size="lg" disabled={session.recording} onClick={session.reset}>
        {t.fillForms.newIncident}
      </Button>
    )
  } else if (step === 4) {
    action = (
      <Button size="lg" disabled={busy || session.recording} onClick={() => void session.exportAll(unsaved)}>
        {busy ? t.fillForms.saving : countText(unsaved.length, t.fillForms.exportOne, t.fillForms.exportMany)}
      </Button>
    )
  } else if (active?.reviewed) {
    action = (
      <Button variant="outline" size="lg" onClick={() => session.setActive(unreviewed[0]!)}>
        {t.fillForms.nextUnreviewed}
      </Button>
    )
  } else if (step === 3 || mode === 'manual') {
    action = (
      <Button size="lg" disabled={busy || requiredBlank.length > 0 || !active?.fields} onClick={session.markReviewed}>
        {unreviewed.length > 1 ? t.fillForms.markReviewedNext : t.fillForms.markReviewed}
      </Button>
    )
  }

  return (
    <footer className="flex items-center justify-between gap-4 min-h-[68px] px-5 py-3 border-t border-zinc-200 bg-white flex-shrink-0">
      <div className="text-[15px] text-zinc-800" aria-live="polite">
        {message}
      </div>
      {action}
    </footer>
  )
}
