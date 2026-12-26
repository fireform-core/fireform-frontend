import { useState, useRef, useCallback, useEffect } from 'react'
import { fetchVoiceAvailable, getTranscribeWsUrl, LLMApiError, transcribeAudio } from '../../lib/api'
import { formatSttErrorMessage } from '../../lib/languageSupport'
import type { SupportedLanguage } from '../../lib/storage'
import { useStore } from '../../store'

export type SttState = 'idle' | 'recording' | 'paused' | 'transcribing'

interface UseSpeechRecordingOptions {
  onInterim?: (interimText: string) => void
  language?: SupportedLanguage | 'auto'
}

function downsampleAndConvertToPCM(
  inputBuffer: Float32Array,
  inputSampleRate: number,
  outputSampleRate = 16000
): Int16Array {
  if (inputSampleRate === outputSampleRate) {
    const output = new Int16Array(inputBuffer.length)
    for (let i = 0; i < inputBuffer.length; i++) {
      const s = Math.max(-1, Math.min(1, inputBuffer[i] ?? 0))
      output[i] = s < 0 ? s * 0x8000 : s * 0x7fff
    }
    return output
  }

  const ratio = inputSampleRate / outputSampleRate
  const outputLength = Math.round(inputBuffer.length / ratio)
  const output = new Int16Array(outputLength)
  for (let i = 0; i < outputLength; i++) {
    const index = i * ratio
    const leftIndex = Math.floor(index)
    const rightIndex = Math.min(leftIndex + 1, inputBuffer.length - 1)
    const fraction = index - leftIndex
    const leftVal = inputBuffer[leftIndex] ?? 0
    const rightVal = inputBuffer[rightIndex] ?? 0
    const sample = leftVal * (1 - fraction) + rightVal * fraction
    const s = Math.max(-1, Math.min(1, sample))
    output[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return output
}

export function useSpeechRecording(
  onTranscribed: (text: string) => void,
  options?: UseSpeechRecordingOptions
) {
  const storeLanguage = useStore(s => s.language)
  const [sttState, setSttState] = useState<SttState>('idle')
  const [sttStatus, setSttStatus] = useState('')
  const [sttError, setSttError] = useState<string | null>(null)
  const [interimTranscript, setInterimTranscript] = useState('')
  const sessionIdRef = useRef(0)
  const sessionLanguageRef = useRef<string | undefined>(undefined)
  const isMountedRef = useRef(true)
  const onInterimRef = useRef(options?.onInterim)
  useEffect(() => {
    onInterimRef.current = options?.onInterim
  }, [options?.onInterim])

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recordedChunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const processorRef = useRef<ScriptProcessorNode | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const isPausedRef = useRef(false)
  const isStreamingRef = useRef(false)
  const finalReceivedRef = useRef(false)
  const isTranscriptionCompletedRef = useRef(false)

  const cleanupAudio = useCallback(() => {
    if (processorRef.current) {
      try { processorRef.current.disconnect() } catch { /* ignore */ }
      processorRef.current = null
    }
    if (audioContextRef.current) {
      try { void audioContextRef.current.close() } catch { /* ignore */ }
      audioContextRef.current = null
    }
    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach(t => t.stop())
      } catch { /* ignore */ }
      streamRef.current = null
    }
    if (mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop()
        }
      } catch { /* ignore */ }
      mediaRecorderRef.current = null
    }
    if (wsRef.current) {
      try { wsRef.current.close() } catch { /* ignore */ }
      wsRef.current = null
    }
    recordedChunksRef.current = []
    isStreamingRef.current = false
    isPausedRef.current = false
  }, [])

  const start = useCallback(async () => {
    if (!isMountedRef.current) return
    const sessionId = ++sessionIdRef.current
    const activeLanguage = options?.language ?? storeLanguage
    sessionLanguageRef.current = activeLanguage
    setSttError(null)
    cleanupAudio()
    const isSessionActive = () =>
      isMountedRef.current && sessionIdRef.current === sessionId
    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = 'Microphone capture not available.'
      setSttError(msg)
      setSttStatus(msg)
      return
    }

    // Check before asking for the microphone, so nobody records a memo that cannot be transcribed.
    const voiceAvailable = await fetchVoiceAvailable()
    if (!isSessionActive()) return
    if (!voiceAvailable) {
      const msg = activeLanguage === 'hi'
        ? formatSttErrorMessage('HINDI_STT_UNAVAILABLE', undefined, activeLanguage)
        : activeLanguage !== 'en' && activeLanguage !== 'auto'
          ? formatSttErrorMessage('STT_UNAVAILABLE', undefined, activeLanguage)
          : 'Voice input is not available here yet. Type the narrative instead.'
      setSttError(msg)
      setSttStatus(msg)
      return
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      })
    } catch {
      if (isSessionActive()) {
        const msg = 'Microphone permission denied.'
        setSttError(msg)
        setSttStatus(msg)
      }
      return
    }
    if (!isSessionActive()) {
      stream.getTracks().forEach(track => track.stop())
      return
    }
    streamRef.current = stream
    setInterimTranscript('')
    recordedChunksRef.current = []
    finalReceivedRef.current = false
    isTranscriptionCompletedRef.current = false
    isPausedRef.current = false
    isStreamingRef.current = false

    // 1. Setup fallback MediaRecorder (for batch transcription if WS unavailable)
    try {
      const recorder = new MediaRecorder(streamRef.current)
      recorder.addEventListener('dataavailable', e => {
        if (e.data?.size > 0) recordedChunksRef.current.push(e.data)
      })
      recorder.start(250)
      mediaRecorderRef.current = recorder
    } catch { /* MediaRecorder unavailable */ }

    // 2. Open WebSocket for live streaming
    const wsUrl = getTranscribeWsUrl({ language: activeLanguage, translate: false })
    try {
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => {
        if (sessionIdRef.current !== sessionId || isTranscriptionCompletedRef.current) return
        isStreamingRef.current = true
      }
      ws.onmessage = event => {
        if (
          sessionIdRef.current !== sessionId ||
          isTranscriptionCompletedRef.current
        ) return
        try {
          const data = JSON.parse(event.data as string)
          const incomingText = ((data.text ?? data.transcript ?? '') as string)
            .replace(/\s+/g, ' ')
            .trim()
          if (data.type === 'interim') {
            if (incomingText) {
              setInterimTranscript(incomingText)
              onInterimRef.current?.(incomingText)
            }
          } else if (data.type === 'final') {
            isTranscriptionCompletedRef.current = true
            finalReceivedRef.current = true
            setInterimTranscript(incomingText)
            onTranscribed(incomingText)
            setSttError(null)
            setSttStatus(incomingText ? 'Transcription added.' : 'No speech detected.')
            cleanupAudio()
            setSttState('idle')
          } else if (data.type === 'error') {
            isStreamingRef.current = false
            const code = typeof data.error_code === 'string' ? data.error_code : undefined
            const detail = typeof data.message === 'string' ? data.message : undefined
            if (
              code === 'HINDI_STT_UNAVAILABLE' ||
              code === 'UNSUPPORTED_LANGUAGE_MODEL' ||
              code === 'UNSUPPORTED_LANGUAGE'
            ) {
              isTranscriptionCompletedRef.current = true
              const message = formatSttErrorMessage(code, detail, activeLanguage)
              setSttError(message)
              setSttStatus(message)
              cleanupAudio()
              setSttState('idle')
            } else if (code === 'WHISPER_UNAVAILABLE') {
              setSttStatus('Whisper offline — falling back to batch mode.')
            } else if (detail) {
              setSttError(detail)
              setSttStatus(detail)
            }
          }
        } catch { /* non-JSON frame */ }
      }
      ws.onerror = () => {
        if (sessionIdRef.current !== sessionId) return
        isStreamingRef.current = false
      }
      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null
        }

        if (sessionIdRef.current !== sessionId) return
        isStreamingRef.current = false
      }
    } catch { isStreamingRef.current = false }

    // 3. Web Audio API: capture mono 16kHz PCM and pipe to WebSocket
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const audioCtx = new AudioCtx()
      audioContextRef.current = audioCtx

      const sourceNode = audioCtx.createMediaStreamSource(streamRef.current as MediaStream)
      const processor = audioCtx.createScriptProcessor(4096, 1, 1)
      processorRef.current = processor

      processor.onaudioprocess = e => {
        if (isPausedRef.current) return
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return
        const channelData = e.inputBuffer.getChannelData(0)
        const pcm16 = downsampleAndConvertToPCM(channelData, audioCtx.sampleRate, 16000)
        try { wsRef.current.send(pcm16.buffer) } catch { /* send failure */ }
      }

      // Mute output to avoid feedback
      const muteGain = audioCtx.createGain()
      muteGain.gain.value = 0
      sourceNode.connect(processor)
      processor.connect(muteGain)
      muteGain.connect(audioCtx.destination)
    } catch { /* AudioContext failure */ }

    setSttState('recording')
    setSttStatus('Recording…')
  }, [cleanupAudio, onTranscribed, options?.language, storeLanguage])

  const togglePause = useCallback(() => {
    const recorder = mediaRecorderRef.current
    if (sttState === 'recording') {
      isPausedRef.current = true
      if (recorder?.state === 'recording') recorder.pause()
      setSttState('paused')
      setSttStatus('Paused.')
    } else if (sttState === 'paused') {
      isPausedRef.current = false
      if (recorder?.state === 'paused') recorder.resume()
      setSttState('recording')
      setSttStatus('Recording…')
    }
  }, [sttState])

  const stop = useCallback(async () => {
    const sessionId = sessionIdRef.current
    setSttStatus('Finishing capture…')
    setSttState('transcribing')

    const ws = wsRef.current
    const wasStreaming = isStreamingRef.current && ws?.readyState === WebSocket.OPEN

    if (wasStreaming && ws) {
      try { ws.send(JSON.stringify({ action: 'stop' })) } catch { /* ignore */ }
      // Wait up to 5 s for the final frame or WebSocket closure.
      await new Promise<void>(resolve => {
        let settled = false
        let interval: ReturnType<typeof setInterval>
        let timeout: ReturnType<typeof setTimeout>
        const finish = () => {
          if (settled) return
          settled = true
          clearInterval(interval)
          clearTimeout(timeout)
          resolve()
        }
        interval = setInterval(() => {
          if (finalReceivedRef.current || wsRef.current !== ws) {
            finish()
          }
        }, 100)

        timeout = setTimeout(finish, 5000)
      })
      if (sessionIdRef.current !== sessionId) return

      if (finalReceivedRef.current) {
        cleanupAudio()
        setSttState('idle')
        return
      }
    }

    // Fallback: batch REST transcription
    isTranscriptionCompletedRef.current = true
    const recorder = mediaRecorderRef.current
    const mimeType = recorder?.mimeType || 'audio/webm'
    if (recorder && recorder.state !== 'inactive') {
      await new Promise<void>(resolve => {
        const handleStop = () => resolve()

        recorder.addEventListener('stop', handleStop, { once: true })

        try {
          recorder.stop()
        } catch {
          recorder.removeEventListener('stop', handleStop)
          resolve()
        }
      })
    }
    if (sessionIdRef.current !== sessionId) return
    const blob = new Blob(recordedChunksRef.current, { type: mimeType })
    cleanupAudio()
    if (!blob.size) {
      setSttState('idle')
      setSttStatus('Nothing recorded.')
      return
    }

    try {
      const text = await transcribeAudio(blob, { language: sessionLanguageRef.current })
      if (sessionIdRef.current !== sessionId) return
      const clean = (text || '').replace(/\s+/g, ' ').trim()
      onTranscribed(clean)
      setSttError(null)
      setSttStatus(clean ? 'Transcription added.' : 'No speech detected.')
    } catch (e: unknown) {
      if (sessionIdRef.current !== sessionId) return
      const code = e instanceof LLMApiError ? e.code : undefined
      const rawMessage = e instanceof Error ? e.message : String(e)
      const message = code
        ? formatSttErrorMessage(code, rawMessage, sessionLanguageRef.current)
        : `Transcription failed: ${rawMessage}`
      setSttError(message)
      setSttStatus(message)
    }
    cleanupAudio()
    setSttState('idle')
  }, [cleanupAudio, onTranscribed])

  useEffect(() => {
    isMountedRef.current = true

    return () => {
      isMountedRef.current = false
      // Invalidate pending async start() calls on unmount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      sessionIdRef.current++
      cleanupAudio()
    }
  }, [cleanupAudio])
  return {
    sttState,
    sttStatus,
    sttError,
    interimTranscript,
    start,
    togglePause,
    stop,
  }
}
