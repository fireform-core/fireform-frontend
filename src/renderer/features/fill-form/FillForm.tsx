import { useState, useRef } from 'react'
import { useStore } from '../../store'
import { useSpeechRecording } from './hooks'
import { fillTemplate, LLMApiError } from '../../lib/api'
import { formatLanguageCompatibilityMessage } from '../../lib/languageSupport'
import { saveLastOutputPath } from '../../lib/storage'
import { pluralize } from '../../lib/utils'

import { WeatherModal } from '../weather-forecast/WeatherForecast'
import { ZipcodeModal } from '../zipcode-resolver/ZipcodeResolver'
import { useDeleteTemplate } from '../../lib/useDeleteTemplate'
import { ConfirmDialog, TrashIcon } from '../../components/ConfirmDialog'
import { ModelSelector } from '../../components/ModelSelector'
import { InfoTooltip } from '../../components/InfoTooltip'
import { useTranslation } from '../../lib/i18n'

export function FillForm() {
  const { t } = useTranslation()
  const { templates, selectedFillIds, toggleFillSelection, setActiveTab, setPreviewPath, selectedLLM, language } =
    useStore(s => ({
      templates: s.templates,
      selectedFillIds: s.selectedFillIds,
      toggleFillSelection: s.toggleFillSelection,
      setActiveTab: s.setActiveTab,
      setPreviewPath: s.setPreviewPath,
      selectedLLM: s.selectedLLM,
      language: s.language,
    }))

  const del = useDeleteTemplate()
  const [inputText, setInputText] = useState('')
  const [status, setStatus] = useState({ message: '', type: '' })
  const [jsonResponse, setJsonResponse] = useState<unknown>(null)
  const [selectionError, setSelectionError] = useState(false)
  const [isWeatherOpen, setIsWeatherOpen] = useState(false)
  const [weatherData, setWeatherData] = useState<string | null>(null)
  const [isLocationOpen, setIsLocationOpen] = useState(false)
  const [initialWeatherLat, setInitialWeatherLat] = useState<number | undefined>(undefined)
  const [initialWeatherLon, setInitialWeatherLon] = useState<number | undefined>(undefined)
  const [includeProfileContext, setIncludeProfileContext] = useState(false)

  function handleFetchWeatherFromLocation(lat: number, lon: number) {
    setInitialWeatherLat(lat)
    setInitialWeatherLon(lon)
    setIsLocationOpen(false)
    setIsWeatherOpen(true)
  }

  const baseTextRef = useRef('')

  const {
    sttState,
    sttStatus,
    sttError,
    start,
    togglePause,
    stop,
  } = useSpeechRecording(
    text => {
      if (!text) return
      const clean = text.replace(/\s+/g, ' ').trim()
      const base = baseTextRef.current
      const combined = base ? `${base} ${clean}` : clean
      const normalized = combined.replace(/\s+/g, ' ').trim()
      setInputText(normalized)
      baseTextRef.current = normalized
    },
    {
      language,
      onInterim: interim => {
        if (!interim) return
        const clean = interim.replace(/\s+/g, ' ').trim()
        const base = baseTextRef.current
        const combined = base ? `${base} ${clean}` : clean
        setInputText(combined.replace(/\s+/g, ' ').trim())
      },
    }
  )

  const handleStartRecording = () => {
    baseTextRef.current = inputText.replace(/\s+/g, ' ').trim()
    void start()
  }

  const count = selectedFillIds.length

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setJsonResponse(null)
    setStatus({ message: '', type: '' })

    if (!count) {
      setSelectionError(true)
      setStatus({ message: 'Select at least one form to fill.', type: 'error' })
      return
    }
    setSelectionError(false)

    if (!inputText.trim()) {
      setStatus({ message: 'Input text is required.', type: 'error' })
      return
    }

    if (!selectedLLM) {
      setStatus({ message: 'Select an available provider and model in Settings first.', type: 'error' })
      return
    }
    setStatus({ message: `Filling ${pluralize(count, 'form')}…`, type: 'info' })

    const results: Record<string, unknown>[] = []
    const errors: string[] = []

    let finalInputText = inputText.trim()
    if (weatherData) finalInputText += `\n\n${weatherData}`
    for (const id of selectedFillIds) {
      try {
        const result = await fillTemplate({
          template_id: id,
          input_text: finalInputText,
          provider: selectedLLM.provider,
          model: selectedLLM.model,
          include_profile_context: includeProfileContext,
          language,
        })
        results.push(result)
      } catch (e: unknown) {
        const template = templates.find(t => t.id === id)
        const label = template?.name || `id ${id}`
        const detail =
          e instanceof LLMApiError &&
          (e.code === 'UNSUPPORTED_LANGUAGE_MODEL' || e.code === 'UNSUPPORTED_LANGUAGE')
            ? formatLanguageCompatibilityMessage(e.code, e.message, language)
            : (e as Error).message
        errors.push(`${label}: ${detail}`)
      }
    }

    const lastResult = results[results.length - 1]
    if (lastResult) {
      setJsonResponse(results.length === 1 ? lastResult : results)
      if (lastResult['output_pdf_path']) {
        const path = lastResult['output_pdf_path'] as string
        saveLastOutputPath(path)
        setPreviewPath(path)
      }
    }

    const parts: string[] = []
    if (results.length) parts.push(`${results.length} filled`)
    if (errors.length) parts.push(`${errors.length} failed`)
    const level = errors.length ? (results.length ? 'info' : 'error') : 'success'
    const detail = errors.length ? ` ${errors.join('; ')}` : ''
    setStatus({ message: `${parts.join(', ')}.${detail}`, type: level })

    if (lastResult?.['output_pdf_path']) {
      setActiveTab('pdfPreviewer')
    }
  }

  function handleTilePreview(pdfPath: string) {
    setPreviewPath(pdfPath)
    setActiveTab('pdfPreviewer')
  }

  const isRecording = sttState === 'recording'
  const isPaused = sttState === 'paused'
  const isTranscribing = sttState === 'transcribing'

  return (
    <section className="panel card">
      <h2>Fill Form</h2>
      <form className="stacked-form" onSubmit={handleSubmit}>
        <label htmlFor="inputText">Incident Input Text</label>

        <div className={`stt-controls${isRecording ? ' is-recording' : ''}${isPaused ? ' is-paused' : ''}`}>
          <button
            type="button"
            className="secondary-btn stt-btn"
            disabled={isRecording || isPaused || isTranscribing}
            onClick={handleStartRecording}
          >
            <span className="stt-dot" aria-hidden="true" />
            Record
          </button>
          <button
            type="button"
            className="secondary-btn stt-btn"
            disabled={!isRecording && !isPaused}
            onClick={togglePause}
          >
            {isPaused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            className="secondary-btn stt-btn"
            disabled={!isRecording && !isPaused}
            onClick={stop}
          >
            Stop &amp; Transcribe
          </button>
          <span
            className={`stt-status${sttError ? ' error' : ''}`}
            role={sttError ? 'alert' : undefined}
            aria-live="polite"
          >
            {sttStatus}
          </span>
        </div>

        <textarea
          id="inputText"
          rows={6}
          placeholder="Describe the incident using natural language, or use the recorder above..."
          value={inputText}
          onChange={e => setInputText(e.target.value)}
        />

        <label>Forms to fill</label>
        <p className={`helper${selectionError ? ' error' : ''}`} aria-live="polite">
          {!count ? 'Select one or more forms to fill.' : `${pluralize(count, 'form')} selected.`}
        </p>

        {!templates.length ? (
          <p className="empty-state">No templates yet — create one in the Create Template tab.</p>
        ) : (
          <div className="template-tiles">
            {templates.map(template => {
              const selected = selectedFillIds.includes(template.id)
              const fieldCount =
                typeof template.field_count === 'number'
                  ? template.field_count
                  : template.fields?.schema?.properties
                    ? Object.keys(template.fields.schema.properties).length
                    : Object.keys(template.fields || {}).length
              return (

                <div
                  key={template.id}
                  className={`template-tile${selected ? ' selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected}
                  onClick={() => toggleFillSelection(template.id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      toggleFillSelection(template.id)
                    }
                  }}
                >
                  <button
                    type="button"
                    className="item-delete-btn"
                    title="Delete template"
                    aria-label={`Delete ${template.name || 'Untitled'}`}
                    onClick={e => {
                      e.stopPropagation()
                      del.request(template)
                    }}
                    onKeyDown={e => e.stopPropagation()}
                  >
                    <TrashIcon />
                  </button>
                  <div className="tile-body">
                    <span className="tile-title">{template.name || 'Untitled'}</span>
                    <span className="tile-meta">{pluralize(fieldCount, 'field')}</span>
                  </div>
                  <button
                    type="button"
                    className="tile-preview-btn"
                    onClick={e => {
                      e.stopPropagation()
                      handleTilePreview(template.pdf_path || '')
                    }}
                  >
                    Preview
                  </button>
                </div>
              )
            })}
          </div>
        )}

        <ModelSelector />

        <div className="flex items-center gap-1.5">
          <label className="profile-context-toggle">
            <input
              type="checkbox"
              checked={includeProfileContext}
              onChange={e => setIncludeProfileContext(e.target.checked)}
            />
            <span>{t.studio.includeProfileContext}</span>
          </label>
          <InfoTooltip
            text={t.studio.includeProfileContextHelp}
            label={t.studio.includeProfileContext}
          />
        </div>

        <p><b>External APIs</b></p>

        <div className="horizontal-layout">
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setIsLocationOpen(true)}
          >
            Location
          </button>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setIsWeatherOpen(true)}
          >
            Weather
          </button>
          {weatherData && (
            <div className="weather-attachment-badge">
              <span>✓ Weather data attached</span>
              <button
                type="button"
                className="remove-btn"
                onClick={() => setWeatherData(null)}
                title="Remove weather data"
              >
                &times;
              </button>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={count === 0}
          className={count === 0 ? 'is-disabled' : ''}
        >
          {count > 1 ? `Fill ${count} Forms` : 'Fill Form'}
        </button>
      </form>

      <p key={`${status.type}-${status.message}`} className={`status${status.type ? ` ${status.type}` : ''}`} aria-live="polite">
        {status.message}
      </p>
      {jsonResponse != null && (
        <pre className="json-output">{JSON.stringify(jsonResponse, null, 2)}</pre>
      )}

      <p className="pii-notice">
        Submitted form data is stored locally on this device. Any personally
        identifiable information it contains stays on the machine running FireForm.
      </p>

      <WeatherModal
        isOpen={isWeatherOpen}
        onClose={() => setIsWeatherOpen(false)}
        onAgree={(data) => setWeatherData(data)}
        initialLatitude={initialWeatherLat}
        initialLongitude={initialWeatherLon}
      />

      <ZipcodeModal
        isOpen={isLocationOpen}
        onClose={() => setIsLocationOpen(false)}
        onFetchWeather={handleFetchWeatherFromLocation}
      />

      <ConfirmDialog
        isOpen={del.pending !== null}
        title="Delete this template?"
        message={
          <>
            You’re about to permanently delete{' '}
            <span className="target-name">{del.pending?.name || 'Untitled'}</span>. It will be
            removed from Fill Form and Templates, along with its saved submissions and generated
            PDFs. This can’t be undone.
          </>
        }
        busy={del.busy}
        error={del.error}
        onConfirm={del.confirm}
        onCancel={del.cancel}
      />
    </section>
  )
}
