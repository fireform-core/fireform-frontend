import { API_BASE_URL, DEFAULT_TEMPLATE_DIRECTORY } from './constants'
import type { Template } from '../types'

async function parseJsonResponse(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text }
  }
}

function extractErrorMessage(body: unknown, statusCode: number): string {
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>
    if (typeof b['error'] === 'string') return b['error']
    // FireForm 422 body: { error_code, message, validation_errors: [{ field, issue }] }
    if (Array.isArray(b['validation_errors'])) {
      const first = b['validation_errors'][0] as Record<string, unknown> | undefined
      if (first && typeof first['issue'] === 'string') {
        return typeof first['field'] === 'string' && first['field']
          ? `${first['field']}: ${first['issue']}`
          : first['issue']
      }
    }
    // FireForm AppError body: { error_code, message, detail? }
    if (typeof b['message'] === 'string') return b['message']
    if (Array.isArray(b['detail'])) {
      const first = b['detail'][0]
      if (first && typeof first === 'object' && typeof (first as Record<string, unknown>)['msg'] === 'string') {
        return (first as Record<string, unknown>)['msg'] as string
      }
    }
    if (typeof b['detail'] === 'string') return b['detail']
    if (typeof b['raw'] === 'string') return b['raw']
  }
  return `Request failed with status ${statusCode}.`
}

export async function waitForBackend(): Promise<void> {
  while (true) {
    try {
      const response = await fetch(`${API_BASE_URL}/templates`)
      if (response.ok) return
    } catch {
      // keep retrying
    }
    await new Promise(r => setTimeout(r, 500))
  }
}

export type BackendStatus = 'connected' | 'degraded' | 'disconnected'

export interface SystemHealthComponent {
  status?: 'healthy' | 'degraded' | 'unhealthy' | string
  response_time_ms?: number
  provider?: string
  disk_free_gb?: number
  detail?: string
  models_available?: Array<{ name: string }>
}

export interface SystemHealthResponse {
  status: 'healthy' | 'degraded' | 'unhealthy' | string
  version?: string
  uptime_seconds?: number
  components?: Record<string, SystemHealthComponent>
}

export interface SystemHealthProbeResult {
  ok: boolean
  statusCode: number | null
  latencyMs: number
  data: SystemHealthResponse | null
  error?: string
}

export async function fetchSystemHealth(timeoutMs = 5000): Promise<SystemHealthProbeResult> {
  const started = performance.now()
  try {
    const response = await fetch(`${API_BASE_URL}/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    })
    const latencyMs = Math.round(performance.now() - started)
    const body = (await parseJsonResponse(response)) as SystemHealthResponse | null
    return {
      ok: response.ok,
      statusCode: response.status,
      latencyMs,
      data: body && typeof body === 'object' ? body : null,
      error: response.ok ? undefined : `HTTP ${response.status}`,
    }
  } catch (err) {
    return {
      ok: false,
      statusCode: null,
      latencyMs: Math.round(performance.now() - started),
      data: null,
      error: err instanceof Error ? err.message : 'Connection refused or timed out',
    }
  }
}

export interface PortProbeResult {
  reachable: boolean
  latencyMs: number
  detail: string
}

export async function probePortEndpoint(url: string, timeoutMs = 3000): Promise<PortProbeResult> {
  const started = performance.now()
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    const latencyMs = Math.round(performance.now() - started)
    return {
      reachable: response.ok || response.status < 500,
      latencyMs,
      detail: `HTTP ${response.status}`,
    }
  } catch {
    // Retry in no-cors mode so services without CORS headers (e.g. Ollama/Whisper)
    // still register as reachable when the TCP/HTTP port is listening.
    const fallbackStart = performance.now()
    try {
      const opaque = await fetch(url, {
        mode: 'no-cors',
        signal: AbortSignal.timeout(timeoutMs),
      })
      const latencyMs = Math.round(performance.now() - fallbackStart)
      if (opaque.type === 'opaque') {
        return {
          reachable: true,
          latencyMs,
          detail: 'Port listening (CORS restricted)',
        }
      }
      return {
        reachable: true,
        latencyMs,
        detail: `HTTP ${opaque.status}`,
      }
    } catch (err) {
      return {
        reachable: false,
        latencyMs: Math.round(performance.now() - started),
        detail: err instanceof Error ? err.message : 'Connection refused or timed out',
      }
    }
  }
}

// GET /health: 200 = healthy/degraded, 503 = unhealthy (database down).
export async function fetchBackendStatus(): Promise<{ status: BackendStatus; detail: string }> {
  try {
    const response = await fetch(`${API_BASE_URL}/health`, { signal: AbortSignal.timeout(10000) })
    const body = (await parseJsonResponse(response)) as Record<string, unknown>
    const components = (body['components'] || {}) as Record<string, { status?: string }>
    const down = Object.entries(components)
      .filter(([, c]) => c?.status && c.status !== 'healthy')
      .map(([name, c]) => `${name}: ${c.status}`)
      .join(', ')
    if (!response.ok) return { status: 'disconnected', detail: down || `Backend returned ${response.status}` }
    return body['status'] === 'degraded'
      ? { status: 'degraded', detail: down }
      : { status: 'connected', detail: 'All backend services healthy' }
  } catch {
    return { status: 'disconnected', detail: 'Backend not reachable at 127.0.0.1:8000' }
  }
}

// Voice needs a Whisper service behind the backend. The desktop build has none: there /health
// reports Whisper as disabled, or as unhealthy on backends that still probe for it.
export async function fetchVoiceAvailable(): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/health`, { signal: AbortSignal.timeout(10000) })
    const body = (await parseJsonResponse(response)) as Record<string, unknown>
    const components = (body['components'] || {}) as Record<string, { status?: string; detail?: string }>
    const whisper = components['whisper']
    if (!whisper) return true
    return whisper.status === 'healthy' && !/disabled/i.test(whisper.detail || '')
  } catch {
    return true
  }
}

export async function fetchTemplates(): Promise<Template[]> {
  const response = await fetch(`${API_BASE_URL}/templates`)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  if (!Array.isArray(body)) return []
  return (body as Record<string, unknown>[]).map(t => ({
    id: t['id'] as number,
    name: (t['name'] as string) || '',
    description: (t['description'] as string) || '',
    pdf_path: (t['pdf_path'] as string) || '',
    fields: (t['fields'] as Record<string, any>) || {},
    field_count: typeof t['field_count'] === 'number' ? (t['field_count'] as number) : undefined,
  }))
}

export async function createTemplate(payload: {
  name: string
  description: string
  pdf_path: string
  fields?: Record<string, any>
}): Promise<Record<string, unknown>> {
  const response = await fetch(`${API_BASE_URL}/templates/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as Record<string, unknown>
}

// PUT /templates/{id}: only the keys sent are changed; pdf_path is kept as-is.
export async function updateTemplate(
  id: number,
  payload: { name?: string; fields?: Record<string, unknown> }
): Promise<Record<string, unknown>> {
  const response = await fetch(`${API_BASE_URL}/templates/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as Record<string, unknown>
}

export async function uploadTemplatePdf(
  file: File,
  directory: string = DEFAULT_TEMPLATE_DIRECTORY
): Promise<Record<string, unknown>> {
  const formData = new FormData()
  formData.append('file', file, file.name)
  formData.append('directory', directory)
  const response = await fetch(`${API_BASE_URL}/templates/upload`, {
    method: 'POST',
    body: formData,
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as Record<string, unknown>
}

export async function makeFillable(pdfPath: string): Promise<Record<string, unknown>> {
  const response = await fetch(`${API_BASE_URL}/templates/make-fillable`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pdf_path: pdfPath }),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as Record<string, unknown>
}

export async function deleteTemplate(id: number): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/templates/${id}`, {
    method: 'DELETE',
  })
  if (!response.ok) {
    const body = await parseJsonResponse(response)
    throw new Error(extractErrorMessage(body, response.status))
  }
}

export interface LLMModelInfo {
  name: string
  size_gb?: number
  quantization?: string
  loaded?: boolean
  installed?: boolean
  manual?: boolean
}

export interface DownloadableModelInfo {
  name: string
  installed: false
}

export interface LLMModelChoice {
  provider: string
  model: string
}

export interface LLMProviderModels {
  provider: string
  available: boolean
  default_model?: string | null
  detail?: string | null
  error_code?: string | null
  models: LLMModelInfo[]
  downloadable?: DownloadableModelInfo[]
}

export type LLMProviderName = 'ollama' | 'gemini' | 'openai' | 'anthropic' | 'custom' | 'llama_cpp'

export interface LLMModelsResponse {
  default: LLMModelChoice
  providers: LLMProviderModels[]
}

export interface LLMProviderConfig {
  provider: LLMProviderName
  configured: boolean
  source: 'env' | 'ui' | 'none'
  key_hint?: string | null
  enabled: boolean
  external: boolean
  credential_status?: 'available' | 'unavailable' | null
  base_url?: string | null
  structured_output?: boolean | null
}

export interface LLMProviderConfigRequest {
  api_key?: string
  base_url?: string
  structured_output?: boolean
}

export interface LLMProviderValidationResult {
  provider: LLMProviderName
  ok: boolean
  models: LLMModelInfo[]
  detail?: string | null
  error_code?: string | null
}

export interface LLMManualModelResult {
  provider: LLMProviderName
  model: string
  ok: boolean
  detail?: string | null
  error_code?: string | null
}

export interface LLMExternalConsent {
  allow_external: boolean
  source: 'env' | 'ui' | 'none'
}

export class LLMApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly statusCode?: number
  ) {
    super(message)
    this.name = 'LLMApiError'
  }
}

function llmApiError(body: unknown, statusCode: number): LLMApiError {
  if (body && typeof body === 'object') {
    const value = body as Record<string, unknown>
    const code = typeof value['error_code'] === 'string' ? value['error_code'] : undefined
    const message = typeof value['message'] === 'string'
      ? value['message']
      : extractErrorMessage(body, statusCode)
    return new LLMApiError(message, code, statusCode)
  }
  return new LLMApiError(extractErrorMessage(body, statusCode), undefined, statusCode)
}

export function describeLLMError(error: unknown): string {
  const code = error instanceof LLMApiError ? error.code : undefined
  const detail = error instanceof Error ? error.message : 'An unexpected error occurred.'
  const descriptions: Record<string, string> = {
    LLM_AUTH_FAILED: 'The provider rejected the API key. Check the key and try again.',
    LLM_EXTERNAL_CONSENT_REQUIRED: 'Allow sending data to external services before saving this provider.',
    LLM_SECRET_KEY_UNAVAILABLE: 'FireForm cannot read or create its credential-encryption key.',
    LLM_NOT_AVAILABLE: 'This provider or model is not currently available in FireForm.',
    LLM_UNAVAILABLE: 'FireForm could not reach the provider. Check its URL and connection.',
    LLM_MODEL_NOT_FOUND: 'The provider does not offer this model ID.',
    LLM_RATE_LIMITED: 'The provider is rate-limiting requests or the account has no quota.',
    LLM_BAD_RESPONSE: 'The provider refused the request or returned an unsupported response.',
    LLM_CONFIG_ERROR: 'The provider configuration is invalid. Check the URL and options.',
  }
  if (!code) return detail
  const summary = descriptions[code] || 'The provider request failed.'
  return `${summary} (${code})${detail && detail !== summary ? ` ${detail}` : ''}`
}

export interface ModelProgress {
  status: string
  completed?: number
  total?: number
}

export async function fetchLLMModels(refresh = false): Promise<LLMModelsResponse> {
  const query = refresh ? '?refresh=true' : ''
  const response = await fetch(`${API_BASE_URL}/system/llm/models${query}`)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
  return body as LLMModelsResponse
}

export async function deleteOllamaModel(model: string): Promise<{ model: string; deleted: true }> {
  const response = await fetch(`${API_BASE_URL}/system/llm/models`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, provider: 'ollama' }),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
  return body as { model: string; deleted: true }
}

export async function fetchLLMProviderConfigs(): Promise<LLMProviderConfig[]> {
  const response = await fetch(`${API_BASE_URL}/system/llm/providers/config`)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
  return (body as { providers: LLMProviderConfig[] }).providers
}

export async function saveLLMProviderConfig(
  provider: Exclude<LLMProviderName, 'ollama'>,
  config: LLMProviderConfigRequest
): Promise<LLMProviderConfig> {
  const response = await fetch(`${API_BASE_URL}/system/llm/providers/config/${provider}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
  return body as LLMProviderConfig
}

export async function deleteLLMProviderConfig(
  provider: Exclude<LLMProviderName, 'ollama'>
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/system/llm/providers/config/${provider}`, {
    method: 'DELETE',
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
}

export async function validateLLMProviderConfig(
  provider: Exclude<LLMProviderName, 'ollama'>,
  config: LLMProviderConfigRequest
): Promise<LLMProviderValidationResult> {
  const response = await fetch(`${API_BASE_URL}/system/llm/providers/config/${provider}/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
  return body as LLMProviderValidationResult
}

export async function addLLMManualModel(
  provider: Exclude<LLMProviderName, 'ollama'>,
  model: string
): Promise<LLMManualModelResult> {
  const response = await fetch(`${API_BASE_URL}/system/llm/providers/config/${provider}/models`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
  return body as LLMManualModelResult
}

export async function deleteLLMManualModel(
  provider: Exclude<LLMProviderName, 'ollama'>,
  model: string
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/system/llm/providers/config/${provider}/models`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
}

export async function fetchLLMExternalConsent(): Promise<LLMExternalConsent> {
  const response = await fetch(`${API_BASE_URL}/system/llm/external-consent`)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
  return body as LLMExternalConsent
}

export async function setLLMExternalConsent(allowExternal: boolean): Promise<LLMExternalConsent> {
  const response = await fetch(`${API_BASE_URL}/system/llm/external-consent`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ allow_external: allowExternal }),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw llmApiError(body, response.status)
  return body as LLMExternalConsent
}

export async function pullModel(
  model: string,
  onProgress: (progress: ModelProgress) => void,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/system/llm/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'ollama', model }),
    signal,
  })
  if (!response.ok) {
    const body = await parseJsonResponse(response)
    throw llmApiError(body, response.status)
  }
  if (!response.body) throw new Error('Model download did not return a stream.')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let sawSuccess = false
  let streamError = ''

  const processLine = (line: string): void => {
    if (!line.trim()) return
    let event: Record<string, unknown>
    try {
      event = JSON.parse(line) as Record<string, unknown>
    } catch {
      throw new Error('Model download returned invalid progress data.')
    }
    if (typeof event['error'] === 'string') {
      streamError = event['error']
      return
    }

    const progress: ModelProgress = {
      status: typeof event['status'] === 'string' ? event['status'] : '',
      completed: typeof event['completed'] === 'number' ? event['completed'] : undefined,
      total: typeof event['total'] === 'number' ? event['total'] : undefined,
    }
    onProgress(progress)
    if (progress.status === 'success') sawSuccess = true
  }

  while (true) {
    const { value, done } = await reader.read()
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''
    for (const line of lines) processLine(line)
    if (done) break
  }
  if (buffer.trim()) processLine(buffer)
  if (streamError) throw new Error(streamError)
  if (!sawSuccess) throw new Error('Model download ended without success.')
}

export async function fillTemplate(payload: {
  template_id: number
  input_text: string
  provider?: string
  model?: string
  language?: string
}): Promise<Record<string, unknown>> {
  const response = await fetch(`${API_BASE_URL}/forms/fill`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as Record<string, unknown>
}

// --- Fill Forms page: field list, AI extraction, live preview, export -------

export interface FieldBox {
  page: number
  // Fractions of the displayed page, top-left origin
  x: number
  y: number
  w: number
  h: number
}

export interface FormField {
  // PDF widget name: the key used in FormValues
  name: string
  label: string
  type: 'text' | 'checkbox' | 'radio' | 'choice'
  required: boolean
  multiline: boolean
  options: string[]
  boxes: FieldBox[]
}

// Answers for one template. Checkboxes hold "Yes" or "Off"; a radio group one of its options.
export type FormValues = Record<string, string>

async function postJson(path: string, payload: unknown, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  }).catch((error: Error) => {
    // A cancelled request is the caller's own doing; anything else means no answer came back
    if (error.name === 'AbortError') throw error
    throw new Error('The FireForm backend did not respond. Check that it is running, then retry.')
  })
  if (!response.ok) throw new Error(extractErrorMessage(await parseJsonResponse(response), response.status))
  return response
}

export async function fetchTemplateFields(templateId: number): Promise<FormField[]> {
  const response = await fetch(`${API_BASE_URL}/templates/${templateId}/fields`)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return ((body as Record<string, unknown>)['fields'] as FormField[]) || []
}

// Ask the LLM for one template's answers. Nothing is saved until exportForm.
export async function extractFormValues(payload: {
  template_id: number
  input_text: string
  provider?: string
  model?: string
  language?: string
}): Promise<FormValues> {
  const response = await postJson('/forms/extract', payload)
  return ((await response.json()) as { values?: FormValues }).values || {}
}

// The template PDF with `values` written in, for the on-screen preview
export async function previewFormPdf(
  templateId: number,
  values: FormValues,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const response = await postJson('/forms/preview', { template_id: templateId, values }, signal)
  return response.arrayBuffer()
}

export async function exportForm(
  templateId: number,
  values: FormValues,
  inputText: string
): Promise<{ output_pdf_path: string; signing_warning: string | null }> {
  const response = await postJson('/forms/export', {
    template_id: templateId,
    values,
    input_text: inputText,
  })
  const body = (await response.json()) as Record<string, unknown>
  const path = (body['output_pdf_path'] as string) || ''
  // Never report a save that cannot be pointed at
  if (!path) throw new Error('The backend did not say where the PDF was saved.')
  return { output_pdf_path: path, signing_warning: (body['signing_warning'] as string) || null }
}

export function getTranscribeWsUrl(options?: { language?: string; translate?: boolean }): string {
  const wsBase = API_BASE_URL.replace(/^http/, 'ws')
  const params = new URLSearchParams()
  if (options?.language) params.set('language', options.language)
  if (options?.translate !== undefined) params.set('translate', String(options.translate))
  const qs = params.toString()
  return `${wsBase}/ws/transcribe${qs ? `?${qs}` : ''}`
}

export async function transcribeAudio(blob: Blob): Promise<string> {
  const ext = (blob.type || '').split('/')[1]?.split(';')[0]?.trim() || 'webm'
  const formData = new FormData()
  formData.append('audio', blob, `recording.${ext}`)
  const response = await fetch(`${API_BASE_URL}/forms/transcribe`, {
    method: 'POST',
    body: formData,
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return ((body as Record<string, unknown>)['text'] as string || '').trim()
}

export async function resolvePreviewUrl(path: string): Promise<string | null> {
  if (/^https?:\/\//i.test(path)) return path
  const candidate = `${API_BASE_URL}/templates/preview?path=${encodeURIComponent(path)}`
  try {
    // FastAPI answers HEAD on GET routes with 405, so probe with GET and drop the body.
    const response = await fetch(candidate)
    response.body?.cancel().catch(() => {})
    if (response.ok) return candidate
  } catch {
    // unreachable
  }
  return null
}

export async function fetchWeatherForecast(
  latitude: number,
  longitude: number,
  start_date: string,
  end_date: string,
  fields?: string[]
): Promise<Record<string, unknown>> {
  let url = `${API_BASE_URL}/weather/forecast?latitude=${latitude}&longitude=${longitude}&start_date=${start_date}&end_date=${end_date}`
  if (fields && fields.length > 0) {
    url += `&fields=${encodeURIComponent(fields.join(','))}`
  }
  const response = await fetch(url)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as Record<string, unknown>
}

export async function fetchAddressLookup(
  address: string
): Promise<Record<string, unknown>[]> {
  const url = `${API_BASE_URL}/zipcode/lookup-address?address=${encodeURIComponent(address)}`
  const response = await fetch(url)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as Record<string, unknown>[]
}

export interface FormSubmissionData {
  id: number
  template_id: number
  template_name: string
  input_text: string
  output_pdf_path: string
  created_at: string | null
}
export interface AnalyticsData {
  total_submissions: number
  by_template: { template_name: string; count: number }[]
  by_date: { date: string; count: number }[]
  common_terms: { word: string; count: number }[]
}
export async function fetchSubmissions(): Promise<FormSubmissionData[]> {
  const url = `${API_BASE_URL}/forms/submissions`
  const response = await fetch(url)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as FormSubmissionData[]
}
export async function fetchAnalytics(): Promise<AnalyticsData> {
  const url = `${API_BASE_URL}/forms/submissions/analytics`
  const response = await fetch(url)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as AnalyticsData
}

export interface UserProfile {
  profile_id?: string
  name: string
  profession: string
  role: string
  description?: string | null
  custom_fields?: Record<string, string> | null
  created_at?: string
  updated_at?: string
}

export async function fetchProfile(): Promise<UserProfile | null> {
  const response = await fetch(`${API_BASE_URL}/profiles/`)
  if (response.status === 404) return null
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if ('profile_id' in body || 'name' in body) return body as UserProfile
  return null
}

export async function saveProfile(payload: {
  profile_id?: string
  name: string
  profession: string
  role: string
  description?: string | null
  custom_fields?: Record<string, string>
}): Promise<UserProfile> {
  const url = payload.profile_id
    ? `${API_BASE_URL}/profiles/${payload.profile_id}`
    : `${API_BASE_URL}/profiles/`
  const method = payload.profile_id ? 'PATCH' : 'POST'

  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: payload.name,
      profession: payload.profession,
      role: payload.role,
      description: payload.description || null,
      custom_fields: payload.custom_fields || {},
    }),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as UserProfile
}

export interface SigningCertificateStatus {
  configured: boolean
  mode?: 'os' | 'p12' | null
  fingerprint?: string | null
  subject_cn?: string | null
  issuer_cn?: string | null
  valid_until?: string | null
  filename?: string | null
  os_store_supported?: boolean
}

export interface OSCertificateItem {
  fingerprint: string
  subject_cn?: string | null
  issuer_cn?: string | null
  valid_until?: string | null
  key_type?: string | null
}

export interface OSCertificateListResponse {
  supported: boolean
  certificates: OSCertificateItem[]
}

export async function fetchSigningCertificateStatus(): Promise<SigningCertificateStatus> {
  const response = await fetch(`${API_BASE_URL}/profiles/signing-certificate`)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as SigningCertificateStatus
}

export async function fetchOSCertificates(): Promise<OSCertificateListResponse> {
  const response = await fetch(`${API_BASE_URL}/profiles/signing-certificate/os`)
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as OSCertificateListResponse
}

export async function selectOSCertificate(fingerprint: string): Promise<SigningCertificateStatus> {
  const response = await fetch(`${API_BASE_URL}/profiles/signing-certificate/os`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fingerprint }),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
  return body as SigningCertificateStatus
}

export async function deleteSigningCertificate(): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/profiles/signing-certificate`, {
    method: 'DELETE',
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw new Error(extractErrorMessage(body, response.status))
}

// ── Periodic reports (contracts/path/reporting.yaml) ─────────────────────────

export type PeriodType = 'monthly' | 'quarterly' | 'annual'
// The backend also accepts 'both', but GET /reports/{id} then only returns JSON,
// so the UI offers the two formats it can actually deliver.
export type ReportFormat = 'pdf' | 'json'

export interface GenerateReportRequest {
  period_type: PeriodType
  year: number
  month?: number
  quarter?: number
  format: ReportFormat
}

export interface GenerateReportResponse {
  job_id: string
  job_type: string
  status: string
  estimated_seconds?: number | null
  poll_url: string
  report_id: string
}

export interface ReportSummaryGroup {
  period: string
  submission_count: number
}

export interface SubmissionSummaryItem {
  id: number
  template_id: number
  template_name?: string | null
  input_text?: string | null
  output_pdf_path: string
  pdf_url?: string | null
  created_at?: string | null
}

export interface PeriodicReport {
  report_id: string
  period_type: PeriodType
  period_label: string
  generated_at: string
  summary: {
    date_from: string
    date_to: string
    total_submissions: number
    by_template: Record<string, number>
    groups: ReportSummaryGroup[]
  }
  submissions: SubmissionSummaryItem[]
}

export type ReportResult =
  | { state: 'processing'; retryAfterSeconds: number }
  | { state: 'pdf'; blob: Blob; filename: string }
  | { state: 'json'; report: PeriodicReport }

export class ReportApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly statusCode?: number
  ) {
    super(message)
    this.name = 'ReportApiError'
  }
}

function reportApiError(body: unknown, statusCode: number): ReportApiError {
  const code = body && typeof body === 'object' && typeof (body as Record<string, unknown>)['error_code'] === 'string'
    ? (body as Record<string, string>)['error_code']
    : undefined
  return new ReportApiError(extractErrorMessage(body, statusCode), code, statusCode)
}

const DEFAULT_REPORT_RETRY_SECONDS = 10

export async function generateReport(payload: GenerateReportRequest): Promise<GenerateReportResponse> {
  const response = await fetch(`${API_BASE_URL}/reports/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await parseJsonResponse(response)
  if (!response.ok) throw reportApiError(body, response.status)
  return body as GenerateReportResponse
}

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1])
    } catch {
      // fall through to the plain filename
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header)
  return plain?.[1] || fallback
}

// GET /reports/{id}: 202 while generating, 200 with a PDF or a PeriodicReport when done.
// Content-Disposition is only readable if the backend exposes it via CORS, so callers
// pass a readable fallback filename.
export async function fetchReportResult(
  reportId: string,
  fallbackFilename = `fireform-report-${reportId}.pdf`
): Promise<ReportResult> {
  const response = await fetch(`${API_BASE_URL}/reports/${encodeURIComponent(reportId)}`)

  if (response.status === 202) {
    const body = (await parseJsonResponse(response)) as Record<string, unknown>
    const retry = Number(body['retry_after_seconds'])
    return {
      state: 'processing',
      retryAfterSeconds: Number.isFinite(retry) && retry > 0 ? retry : DEFAULT_REPORT_RETRY_SECONDS,
    }
  }

  if (!response.ok) {
    const body = await parseJsonResponse(response)
    throw reportApiError(body, response.status)
  }

  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/pdf')) {
    const blob = await response.blob()
    const filename = filenameFromDisposition(response.headers.get('content-disposition'), fallbackFilename)
    return { state: 'pdf', blob, filename }
  }

  const body = await parseJsonResponse(response)
  return { state: 'json', report: body as PeriodicReport }
}