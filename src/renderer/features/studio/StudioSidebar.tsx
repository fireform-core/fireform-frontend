import { useState, useMemo, useRef, useEffect } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Search,
  Sparkles,
  Upload,
  FileCheck,
} from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { cn } from '../../lib/utils'
import type { FieldRow } from '../../types'
import { FIELD_TYPES, TYPE_VALUE_TO_LABEL } from '../../lib/constants'
import { useTranslation } from '../../lib/i18n'

interface StudioSidebarProps {
  templateName: string
  onTemplateNameChange: (name: string) => void
  templateDescription: string
  onTemplateDescriptionChange: (desc: string) => void
  selectedFile: File | null
  hasPdf: boolean
  onFileSelect: (file: File) => void
  fieldRows: FieldRow[]
  onAddField: () => void
  onRemoveField: (id: string) => void
  onUpdateField: (id: string, updates: Partial<FieldRow>) => void
  selectedFieldId: string | null
  onSelectField: (id: string) => void
  mappedFieldNames?: Set<string>
  mappingAvailable?: boolean
  onMakeFillable: () => void
  isMakeFillableLoading: boolean
  onRegisterTemplate: () => void
  isExistingTemplate: boolean
  isRegistering: boolean
}

export function StudioSidebar({
  templateName,
  onTemplateNameChange,
  templateDescription,
  onTemplateDescriptionChange,
  selectedFile,
  hasPdf,
  onFileSelect,
  fieldRows,
  onAddField,
  onRemoveField,
  onUpdateField,
  selectedFieldId,
  onSelectField,
  mappedFieldNames,
  mappingAvailable = false,
  onMakeFillable,
  isMakeFillableLoading,
  onRegisterTemplate,
  isExistingTemplate,
  isRegistering,
}: StudioSidebarProps) {
  const { t } = useTranslation()
  const [openSections, setOpenSections] = useState({
    template: true,
    fields: true,
    properties: true,
  })
  const [filterQuery, setFilterQuery] = useState('')
  const fieldListRef = useRef<HTMLDivElement>(null)
  const toggleSection = (section: keyof typeof openSections) => {
    setOpenSections(prev => ({ ...prev, [section]: !prev[section] }))
  }

  // Filtered fields based on search input (matching Photo 1 filter input)
  const filteredFields = useMemo(() => {
    if (!filterQuery.trim()) return fieldRows
    const q = filterQuery.toLowerCase()
    return fieldRows.filter(
      f => f.name.toLowerCase().includes(q) || f.type.toLowerCase().includes(q)
    )
  }, [fieldRows, filterQuery])

  // Active selected field for the Field Properties inspector
  const selectedField = fieldRows.find(
    f => f.id === selectedFieldId
  ) ?? null

  const selectedFieldHiddenByFilter = Boolean(
    selectedField && filterQuery.trim() && !filteredFields.some(f => f.id === selectedField.id)
  )

  const getFieldMappedState = (field: FieldRow): boolean | null => {
    // Manually added rows have no PDF identifier and are always unmapped
    if (!field.pdfFieldName) return false
    if (!mappingAvailable) return null
    return Boolean(mappedFieldNames?.has(field.pdfFieldName))
  }

  useEffect(() => {
    if (!selectedFieldId || !openSections.fields || !fieldListRef.current) return
    const target = Array.from(
      fieldListRef.current.querySelectorAll<HTMLElement>('[data-field-row-id]')
    ).find(el => el.dataset.fieldRowId === selectedFieldId)
    target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selectedFieldId, openSections.fields])

  return (
    <aside className="w-96 flex flex-col h-full min-h-0 bg-white border-l border-zinc-200 select-none overflow-hidden font-sans">
      {/* Scrollable Configuration Sections */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-zinc-100">
        {/* Section 1: Template Metadata (Photo 1 matching) */}
        <div className="p-3.5">
          <div
            onClick={() => toggleSection('template')}
            className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-600 cursor-pointer hover:text-zinc-900 mb-2"
          >
            <div className="flex items-center gap-1.5">
              {openSections.template ? (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
              )}
              <span>{t.studio.template}</span>
            </div>
            <span className="text-[11px] font-mono lowercase text-zinc-400 font-normal">
              {templateName}
            </span>
          </div>

          {openSections.template && (
            <div className="space-y-2.5 mt-2">
              <div>
                <Input
                  value={templateName}
                  onChange={e => onTemplateNameChange(e.target.value)}
                  placeholder={t.studio.templateNamePlaceholder}
                  className="font-medium"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-mono text-zinc-500 font-semibold block mb-1">
                  {t.studio.templateDescLabel}
                </label>
                <textarea
                  rows={3}
                  value={templateDescription}
                  onChange={e => onTemplateDescriptionChange(e.target.value)}
                  placeholder={t.studio.templateDescPlaceholder}
                  className="w-full text-xs rounded-md border border-zinc-200 bg-white p-2.5 text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-900 resize-none font-sans"
                />
              </div>

              {/* PDF File Upload Trigger / Dropzone */}
              <div className="border border-dashed border-zinc-200 hover:border-zinc-400 rounded-md p-2.5 text-center bg-zinc-50/50 hover:bg-zinc-50 transition-colors">
                <label className="cursor-pointer block">
                  <input
                    type="file"
                    accept="application/pdf"
                    className="hidden"
                    onChange={e => {
                      if (e.target.files?.[0]) onFileSelect(e.target.files[0])
                    }}
                  />
                  <div className="flex items-center justify-center gap-1.5 text-xs text-zinc-700 font-medium">
                    <Upload className="w-3.5 h-3.5 text-zinc-500" />
                    <span>{selectedFile ? selectedFile.name : t.studio.uploadPdf}</span>
                  </div>
                </label>
              </div>

              <div className="text-[10px] text-zinc-400 text-right">
                {hasPdf ? t.studio.pdfReady : t.studio.noPdfYet}
              </div>
            </div>
          )}
        </div>

        {/* Section 2: Fields List (Photo 1 Matching) */}
        <div className="p-3.5">
          <div
            onClick={() => toggleSection('fields')}
            className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-600 cursor-pointer hover:text-zinc-900 mb-2"
          >
            <div className="flex items-center gap-1.5">
              {openSections.fields ? (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
              )}
              <span>{t.studio.formFields}</span>
            </div>
            <span className="text-[11px] font-mono text-zinc-500 font-semibold">
              {fieldRows.length}
            </span>
          </div>

          {openSections.fields && (
            <div className="space-y-2 mt-2">
              {/* Search Filter Input (matching Photo 1 'Filter fields...') */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
                <Input
                  value={filterQuery}
                  onChange={e => setFilterQuery(e.target.value)}
                  placeholder={t.studio.searchFieldsPlaceholder}
                  className="pl-8 text-xs h-8"
                />
              </div>

              {/* Scrollable Fields List Items */}
              <div
                ref={fieldListRef}
                className="max-h-64 overflow-y-auto space-y-1 pr-0.5 divide-y divide-zinc-50 border border-zinc-100 rounded-md p-1 bg-zinc-50/40"
              >
                {filteredFields.map((field, idx) => {
                  const isSelected = selectedFieldId === field.id
                  const isMapped = getFieldMappedState(field)
                  return (
                    <div
                      key={field.id}
                      data-field-row-id={field.id}
                      className={cn(
                        'flex items-center justify-between gap-1 rounded text-xs transition-colors',
                        isSelected
                          ? 'bg-zinc-900 text-white font-medium'
                          : 'hover:bg-zinc-100 text-zinc-800'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectField(field.id)}
                        aria-pressed={isSelected}
                        className="flex-1 min-w-0 flex items-center gap-2 p-1.5 text-left rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-[-2px]"
                      >
                        <span
                          className={cn(
                            'font-mono text-[10px] w-5 flex-shrink-0',
                            isSelected ? 'text-zinc-300 font-bold' : 'text-zinc-400'
                          )}
                        >
                          #{idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs">{field.name || 'Unnamed Field'}</p>
                          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                            <span
                              className={cn(
                                'text-[9px] uppercase font-mono font-semibold px-1 rounded',
                                isSelected
                                  ? 'bg-blue-900/60 text-blue-200'
                                  : 'bg-blue-50 text-blue-700'
                              )}
                            >
                              {TYPE_VALUE_TO_LABEL[field.type] || field.type}
                            </span>
                            {isMapped === false && (
                              <span
                                className={cn(
                                  'text-[9px] uppercase font-mono font-semibold px-1 rounded',
                                  isSelected
                                    ? 'bg-zinc-700 text-zinc-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200/70'
                                )}
                              >
                                {t.studio.unmapped}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveField(field.id)}
                        className={cn(
                          'p-1.5 mr-0.5 rounded hover:opacity-100 opacity-60 text-xs transition-opacity flex-shrink-0 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600',
                          isSelected ? 'text-zinc-300 hover:text-white' : 'text-zinc-400 hover:text-red-600'
                        )}
                        title="Delete field"
                        aria-label={`Delete ${field.name || 'Unnamed Field'}`}
                      >
                        ×
                      </button>
                    </div>
                  )
                })}
              </div>

              {/* Action Buttons: Add Field & Extract Schema */}
              <div className="flex items-center gap-1.5 pt-1">
                <Button
                  variant="outline"
                  size="xs"
                  onClick={onAddField}
                  className="flex-1 bg-white text-zinc-800 border-zinc-200 text-xs"
                >
                  <Plus className="w-3 h-3 mr-1" />
                  {t.studio.addField}
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={onMakeFillable}
                  disabled={isMakeFillableLoading}
                  className="flex-1 bg-zinc-900 text-white hover:bg-zinc-800 hover:text-white border-zinc-900 text-xs"
                >
                  <Sparkles className="w-3 h-3 mr-1 text-amber-300" />
                  {isMakeFillableLoading ? t.studio.extracting : t.studio.aiSchema}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Section 3: Field Properties Inspector */}
        <div className="p-3.5">
          <div
            onClick={() => toggleSection('properties')}
            className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-600 cursor-pointer hover:text-zinc-900 mb-2"
          >
            <div className="flex items-center gap-1.5">
              {openSections.properties ? (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
              )}
              <span>{t.studio.fieldProperties}</span>
            </div>
          </div>

          {openSections.properties && (
            <div className="space-y-2 mt-2">
              {selectedField ? (
                <div className="space-y-2 bg-zinc-50 p-2.5 rounded-md border border-zinc-200">
                  <div>
                    <label className="text-[10px] uppercase font-mono text-zinc-500 font-semibold block mb-1">
                      {t.studio.fieldLabel}
                    </label>
                    <Input
                      value={selectedField.name}
                      onChange={e =>
                        onUpdateField(selectedField.id, { name: e.target.value })
                      }
                      className="text-xs bg-white"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] uppercase font-mono text-zinc-500 font-semibold block mb-1">
                      {t.studio.dataType}
                    </label>
                    <select
                      value={selectedField.type}
                      onChange={e =>
                        onUpdateField(selectedField.id, { type: e.target.value })
                      }
                      className="w-full text-xs h-8 rounded-md border border-zinc-200 bg-white px-2 font-medium text-zinc-800"
                    >
                      {FIELD_TYPES.map(t => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedField.pdfFieldName && (
                    <div className="pt-1 border-t border-zinc-200/70">
                      <span className="text-[10px] uppercase font-mono text-zinc-500 font-semibold block">
                        {t.studio.pdfField}
                      </span>
                      <p className="text-[11px] font-mono text-zinc-700 break-all mt-0.5">
                        {selectedField.pdfFieldName}
                      </p>
                    </div>
                  )}

                  {getFieldMappedState(selectedField) === false && (
                    <p className="text-[11px] text-amber-700">
                      {t.studio.unmappedFieldHint}
                    </p>
                  )}

                  {selectedFieldHiddenByFilter && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-600 pt-1 border-t border-zinc-200/70">
                      <span>{t.studio.hiddenByFilter}</span>
                      <button
                        type="button"
                        onClick={() => setFilterQuery('')}
                        className="text-blue-600 hover:text-blue-700 font-medium flex-shrink-0"
                      >
                        {t.studio.showAllFields}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-zinc-400 italic py-2 text-center">
                  {t.studio.selectFieldPrompt}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Action Footer (Prominent Full Width Button matching Photo 1) */}
      <div className="p-3 border-t border-zinc-200 bg-white flex-shrink-0">
        <Button
          onClick={onRegisterTemplate}
          disabled={isRegistering || !templateName.trim()}
          className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold h-10 text-sm shadow-sm rounded-md"
        >
          <FileCheck className="w-4 h-4 mr-2" />
          {isExistingTemplate
            ? isRegistering ? t.studio.savingChanges : t.studio.saveChanges
            : isRegistering ? t.studio.registeringTemplate : t.studio.registerTemplate}
        </Button>
      </div>
    </aside>
  )
}
