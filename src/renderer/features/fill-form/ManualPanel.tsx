import { Loader2 } from 'lucide-react'
import { Button } from '../../components/ui/button'
import type { FormField } from '../../lib/api'
import { cn, countText } from '../../lib/utils'
import { useTranslation } from '../../lib/i18n'
import { blankFields, fieldInputId, useFillSession } from './session'

const control =
  'block w-full rounded-lg border border-zinc-300 bg-white px-3 text-base text-zinc-900 select-text ' +
  'focus:outline-none focus:border-blue-600 focus:ring-[3px] focus:ring-blue-200'

/** Every field of the active form as a plain labelled control, in reading order. */
export function ManualPanel({ templateId, formName }: { templateId: number; formName: string }) {
  const { t } = useTranslation()
  const doc = useFillSession(s => s.docs[templateId])
  const { setValue, focusField, loadFields } = useFillSession()

  if (!doc?.fields) {
    return doc?.fieldsError ? (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 space-y-2">
        <p>{t.fillForms.fieldsFailed} {doc.fieldsError}</p>
        <Button variant="outline" size="sm" onClick={() => void loadFields(templateId)}>
          {t.fillForms.retry}
        </Button>
      </div>
    ) : (
      <p className="flex items-center gap-2 text-sm text-zinc-500">
        <Loader2 className="w-4 h-4 animate-spin" />
        {t.fillForms.loadingFields}
      </p>
    )
  }

  const blank = blankFields(doc).length
  return (
    <div>
      <h2 className="text-[17px] font-semibold text-zinc-900 break-words">{formName}</h2>
      <p className="text-[13px] text-zinc-600">
        {doc.fields.length === 0
          ? t.fillForms.noFields
          : `${countText(doc.fields.length, t.fillForms.fieldOne, t.fillForms.fieldMany)} · ${countText(blank, t.fillForms.blankOne, t.fillForms.blankMany)}`}
      </p>

      {doc.fields.map(field => (
        <FieldControl
          key={field.name}
          field={field}
          id={fieldInputId(templateId, field.name)}
          value={doc.values[field.name] ?? ''}
          onChange={value => setValue(templateId, field.name, value)}
          onFocus={() => focusField(field.name)}
        />
      ))}
    </div>
  )
}

interface FieldControlProps {
  field: FormField
  id: string
  value: string
  onChange: (value: string) => void
  onFocus: () => void
}

function FieldControl({ field, id, value, onChange, onFocus }: FieldControlProps) {
  const { t } = useTranslation()
  const label = (
    <>
      {field.label}{' '}
      {field.required && <span className="ml-0.5 text-xs font-semibold text-red-700">{t.fillForms.required}</span>}
    </>
  )

  if (field.type === 'checkbox') {
    return (
      <label className="flex items-center gap-3 my-3 text-[15px] font-medium text-zinc-800 focus-within:text-blue-700">
        <input
          id={id}
          type="checkbox"
          checked={value === 'Yes'}
          onChange={e => onChange(e.target.checked ? 'Yes' : 'Off')}
          onFocus={onFocus}
          className="w-5 h-5 flex-shrink-0 accent-blue-700"
        />
        <span>{label}</span>
      </label>
    )
  }

  return (
    <label className="block my-3 text-[15px] font-medium text-zinc-800 focus-within:text-blue-700">
      {label}
      {field.type === 'text' && field.multiline ? (
        <textarea
          id={id}
          rows={3}
          value={value}
          onChange={e => onChange(e.target.value)}
          onFocus={onFocus}
          className={cn(control, 'mt-1.5 py-2.5 leading-normal resize-y')}
        />
      ) : field.type === 'text' ? (
        <input
          id={id}
          type="text"
          value={value}
          onChange={e => onChange(e.target.value)}
          onFocus={onFocus}
          autoComplete="off"
          className={cn(control, 'mt-1.5 h-11')}
        />
      ) : (
        // Radio groups and dropdowns: one of the PDF's own options, or none
        <select
          id={id}
          value={value === 'Off' ? '' : value}
          onChange={e => onChange(e.target.value)}
          onFocus={onFocus}
          className={cn(control, 'mt-1.5 h-11')}
        >
          <option value="">{t.fillForms.noChoice}</option>
          {/* An answer that is not one of the options is still shown, so it can be seen and changed */}
          {value && value !== 'Off' && !field.options.includes(value) && <option value={value}>{value}</option>}
          {field.options.map(option => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      )}
    </label>
  )
}
