import { useMemo, useState } from 'react'
import { ArrowRight, FileText, Search } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { cn, countText } from '../../lib/utils'
import { useTranslation } from '../../lib/i18n'
import { useStore } from '../../store'
import { useFillSession } from './session'

// Search only earns its space once the library no longer fits on one screen
const SEARCH_FROM = 7

/** Step 1: pick the forms for this incident. Changes apply only on Continue / Update. */
export function FormPicker() {
  const { t } = useTranslation()
  const templates = useStore(s => s.templates)
  const setActiveTab = useStore(s => s.setActiveTab)
  const { selectedIds, setSelection, cancelChoosing } = useFillSession()
  const [draft, setDraft] = useState<number[]>(selectedIds)
  const [query, setQuery] = useState('')

  const editing = selectedIds.length > 0
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? templates.filter(tpl => `${tpl.name} ${tpl.description ?? ''}`.toLowerCase().includes(q)) : templates
  }, [templates, query])
  const allVisiblePicked = visible.length > 0 && visible.every(tpl => draft.includes(tpl.id))

  const toggle = (id: number) =>
    setDraft(ids => (ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id]))
  const toggleAll = () => {
    const visibleIds = visible.map(tpl => tpl.id)
    setDraft(ids =>
      allVisiblePicked ? ids.filter(id => !visibleIds.includes(id)) : [...new Set([...ids, ...visibleIds])]
    )
  }

  // Library order, which also drops a template deleted since it was ticked
  const confirm = () => setSelection(templates.filter(tpl => draft.includes(tpl.id)).map(tpl => tpl.id))

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="max-w-[660px] mx-auto px-6 py-8">
          <h1 className="text-[26px] font-bold tracking-tight text-zinc-900">{t.fillForms.chooseTitle}</h1>
          <p className="mt-1.5 mb-6 text-[15px] text-zinc-600">{t.fillForms.chooseSubtitle}</p>

          {templates.length === 0 ? (
            <div className="p-10 text-center border border-dashed border-zinc-300 rounded-lg">
              <p className="text-sm font-semibold text-zinc-800">{t.fillForms.noTemplates}</p>
              <Button variant="outline" className="mt-4" onClick={() => setActiveTab('studio')}>
                {t.templatesList.openStudio}
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 mb-1">
                <span className="text-sm font-semibold text-zinc-900">{t.fillForms.availableTemplates}</span>
                <button
                  type="button"
                  onClick={toggleAll}
                  className="text-sm font-semibold text-blue-700 hover:underline px-1 py-1 rounded"
                >
                  {allVisiblePicked ? t.fillForms.clearAll : t.fillForms.selectAll}
                </button>
              </div>

              {templates.length >= SEARCH_FROM && (
                <div className="relative mb-1">
                  <Search className="w-4 h-4 absolute left-3 top-3 text-zinc-400" />
                  <Input
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder={t.templatesList.searchPlaceholder}
                    className="pl-9 h-10 text-sm"
                  />
                </div>
              )}

              {visible.map(tpl => {
                const picked = draft.includes(tpl.id)
                return (
                  <label
                    key={tpl.id}
                    className={cn(
                      'flex items-center gap-4 my-3 p-4 rounded-lg border cursor-pointer transition-colors',
                      'focus-within:ring-2 focus-within:ring-blue-300',
                      picked ? 'bg-blue-50 border-blue-300' : 'bg-white border-zinc-200 hover:border-zinc-400'
                    )}
                  >
                    <FileText className="w-6 h-6 flex-shrink-0 text-zinc-500" strokeWidth={1.6} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-base font-semibold text-zinc-900 break-words">
                        {tpl.name || t.fillForms.untitled}
                      </span>
                      {tpl.description && (
                        <span className="block mt-0.5 text-sm text-zinc-600 line-clamp-2">{tpl.description}</span>
                      )}
                    </span>
                    <input
                      type="checkbox"
                      checked={picked}
                      onChange={() => toggle(tpl.id)}
                      className="w-[22px] h-[22px] flex-shrink-0 accent-blue-700 cursor-pointer"
                    />
                  </label>
                )
              })}
              {visible.length === 0 && (
                <p className="py-8 text-center text-sm text-zinc-500">{t.templatesList.noTemplatesFound}</p>
              )}
            </>
          )}
        </div>
      </div>

      <footer className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-zinc-200 bg-white flex-shrink-0">
        <span className="text-sm font-semibold text-zinc-900" aria-live="polite">
          {countText(draft.length, t.fillForms.selectedOne, t.fillForms.selectedMany)}
        </span>
        <div className="flex items-center gap-2">
          {editing && (
            <Button variant="outline" size="lg" onClick={cancelChoosing}>
              {t.fillForms.cancel}
            </Button>
          )}
          <Button size="lg" disabled={draft.length === 0} onClick={confirm}>
            {editing ? t.fillForms.updateForms : t.fillForms.continueToFill}
            <ArrowRight className="w-4 h-4 ml-1.5" />
          </Button>
        </div>
      </footer>
    </div>
  )
}
