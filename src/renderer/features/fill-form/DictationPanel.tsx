import { useEffect, useRef, useState } from 'react'
import { CloudRain, Loader2, MapPin, Mic, RotateCcw, Sparkles, Square } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { cn, countText } from '../../lib/utils'
import { useTranslation } from '../../lib/i18n'
import { useStore } from '../../store'
import { WeatherModal } from '../weather-forecast/WeatherForecast'
import { ZipcodeModal } from '../zipcode-resolver/ZipcodeResolver'
import { useSpeechRecording } from './hooks'
import { isBusy, useFillSession } from './session'

/** Dictate or type the incident once, then fill every selected form from it. */
export function DictationPanel({ formNames }: { formNames: Record<number, string> }) {
  const { t } = useTranslation()
  const narrative = useStore(s => s.narrativeText)
  const setNarrative = useStore(s => s.setNarrativeText)
  const selectedLLM = useStore(s => s.selectedLLM)
  const setActiveTab = useStore(s => s.setActiveTab)
  const { selectedIds, docs, autoFill, setRecording } = useFillSession()

  const [weatherOpen, setWeatherOpen] = useState(false)
  const [addressOpen, setAddressOpen] = useState(false)
  const [weatherCoords, setWeatherCoords] = useState<{ lat: number; lon: number } | null>(null)

  // Dictation is appended to whatever was already typed when recording started
  const narrativeBefore = useRef('')
  const appendSpeech = (speech: string, keep: boolean) => {
    const clean = speech.replace(/\s+/g, ' ').trim()
    if (!clean) return
    const combined = narrativeBefore.current ? `${narrativeBefore.current}\n${clean}` : clean
    setNarrative(combined)
    if (keep) narrativeBefore.current = combined
  }
  const { sttState, sttStatus, start, stop } = useSpeechRecording(text => appendSpeech(text, true), {
    onInterim: text => appendSpeech(text, false),
  })
  const recording = sttState === 'recording'
  const transcribing = sttState === 'transcribing'

  // Other controls (Manual, Change forms) wait until the recording is safely in the narrative
  useEffect(() => {
    setRecording(sttState !== 'idle')
    return () => setRecording(false)
  }, [sttState, setRecording])

  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (!recording) return
    const tick = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(tick)
  }, [recording])
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000))
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

  const toggleRecording = () => {
    if (recording) return void stop()
    narrativeBefore.current = narrative.trim()
    setStartedAt(Date.now())
    setNow(Date.now())
    void start()
  }

  const filling = selectedIds.some(id => isBusy(docs[id]))
  const failedIds = selectedIds.filter(id => docs[id]?.fill.status === 'failed')
  const voiceProblem = /denied|failed|not available|no speech|nothing recorded/i.test(sttStatus)

  return (
    <div className="space-y-3">
      <h2 className="text-[17px] font-semibold text-zinc-900">{t.studio.incidentNarrative}</h2>

      <Button
        onClick={toggleRecording}
        disabled={transcribing}
        aria-pressed={recording}
        className={cn('w-full h-12 text-base font-semibold', recording && 'bg-red-700 hover:bg-red-800')}
      >
        {transcribing ? (
          <>
            <Loader2 className="w-5 h-5 mr-2 animate-spin" />
            {t.studio.transcribing}
          </>
        ) : recording ? (
          <>
            <Square className="w-3.5 h-3.5 mr-2.5 fill-current" />
            {t.fillForms.stopDictation}
            <span className="ml-2.5 font-mono tabular-nums font-medium">{clock}</span>
          </>
        ) : (
          <>
            <Mic className="w-5 h-5 mr-2" />
            {t.studio.dictate}
          </>
        )}
      </Button>
      {voiceProblem && (
        <p role="alert" className="text-[13px] text-red-700">
          {sttStatus}
        </p>
      )}

      <textarea
        rows={7}
        value={narrative}
        onChange={e => setNarrative(e.target.value)}
        aria-label={t.studio.incidentNarrative}
        placeholder={t.fillForms.narrativePlaceholder}
        className="block w-full rounded-lg border border-zinc-300 bg-white p-3 text-base leading-normal text-zinc-900 select-text placeholder:text-zinc-400 resize-y focus:outline-none focus:ring-2 focus:ring-blue-600"
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => setWeatherOpen(true)} className="text-[13px]">
          <CloudRain className="w-4 h-4 mr-1.5 text-blue-600" />
          {t.studio.weather}
        </Button>
        <Button variant="outline" onClick={() => setAddressOpen(true)} className="text-[13px]">
          <MapPin className="w-4 h-4 mr-1.5 text-emerald-600" />
          {t.studio.address}
        </Button>
      </div>

      <Button
        onClick={() => void autoFill()}
        disabled={!narrative.trim() || !selectedLLM || recording || transcribing || filling}
        className="w-full h-12 text-base font-semibold bg-blue-600 hover:bg-blue-700"
      >
        {filling ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <Sparkles className="w-5 h-5 mr-2" />}
        {filling
          ? t.fillForms.filling
          : countText(selectedIds.length, t.fillForms.autoFillOne, t.fillForms.autoFillMany)}
      </Button>
      {selectedLLM ? (
        <p className="text-xs text-zinc-500 font-mono truncate">
          {selectedLLM.provider} · {selectedLLM.model}
        </p>
      ) : (
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className="text-[13px] text-red-700 underline text-left"
        >
          {t.fillForms.noModel}
        </button>
      )}

      {failedIds.length > 0 && !filling && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-[13px] text-red-800 space-y-1.5">
          {failedIds.map(id => (
            <p key={id}>
              <span className="font-semibold">{formNames[id]}:</span> {docs[id]?.fill.error}
            </p>
          ))}
          <Button variant="outline" size="sm" onClick={() => void autoFill(failedIds)}>
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            {t.fillForms.retryFailed}
          </Button>
        </div>
      )}

      <WeatherModal
        isOpen={weatherOpen}
        onClose={() => setWeatherOpen(false)}
        initialLatitude={weatherCoords?.lat}
        initialLongitude={weatherCoords?.lon}
        onAgree={weatherText => {
          setNarrative(prev => (prev ? `${prev}\n\n[WEATHER CONDITIONS]\n${weatherText}` : weatherText))
          setWeatherOpen(false)
        }}
      />
      <ZipcodeModal
        isOpen={addressOpen}
        onClose={() => setAddressOpen(false)}
        onFetchWeather={(lat, lon) => {
          setWeatherCoords({ lat, lon })
          setAddressOpen(false)
          setWeatherOpen(true)
        }}
      />
    </div>
  )
}
