import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  HardDrive,
  Loader2,
  Mic,
  Network,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react'
import { Button } from '../../components/ui/button'
import {
  fetchLLMModels,
  fetchLLMProviderConfigs,
  fetchSystemHealth,
  probePortEndpoint,
  type LLMModelsResponse,
  type LLMProviderConfig,
  type PortProbeResult,
  type SystemHealthProbeResult,
} from '../../lib/api'
import { API_BASE_URL } from '../../lib/constants'
import { localeFor, useTranslation } from '../../lib/i18n'
import { requiresExplicitModelCompatibility } from '../../lib/languageSupport'
import { cn } from '../../lib/utils'

type DiagnosticState = 'connected' | 'degraded' | 'unreachable' | 'disabled' | 'checking'

interface ServiceRow {
  id: string
  name: string
  category: 'core' | 'llm' | 'infra'
  port: string
  endpoint: string
  state: DiagnosticState
  latencyMs?: number | null
  portReachable?: boolean | null
  detail: string
}

function extractPort(rawUrl: string | null | undefined, fallbackPort: string): string {
  if (!rawUrl) return fallbackPort
  try {
    const parsed = new URL(rawUrl)
    if (parsed.port) return parsed.port
    return parsed.protocol === 'https:' ? '443' : '80'
  } catch {
    return fallbackPort
  }
}

function formatUptime(seconds?: number): string {
  if (typeof seconds !== 'number' || Number.isNaN(seconds)) return '—'
  if (seconds < 60) return `${seconds}s`
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  if (mins < 60) return `${mins}m ${secs}s`
  const hrs = Math.floor(mins / 60)
  return `${hrs}h ${mins % 60}m`
}

function statusBadge(state: DiagnosticState) {
  switch (state) {
    case 'connected':
      return {
        label: 'Connected',
        classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        Icon: CheckCircle2,
      }
    case 'degraded':
      return {
        label: 'Degraded',
        classes: 'bg-amber-50 text-amber-700 border-amber-200',
        Icon: AlertTriangle,
      }
    case 'disabled':
      return {
        label: 'Disabled',
        classes: 'bg-zinc-100 text-zinc-600 border-zinc-200',
        Icon: Network,
      }
    case 'checking':
      return {
        label: 'Checking',
        classes: 'bg-zinc-100 text-zinc-600 border-zinc-200',
        Icon: Loader2,
      }
    default:
      return {
        label: 'Unreachable',
        classes: 'bg-rose-50 text-rose-700 border-rose-200',
        Icon: XCircle,
      }
  }
}

function rowIcon(id: string) {
  if (id === 'backend') return Server
  if (id === 'database') return Database
  if (id === 'whisper') return Mic
  if (id === 'storage') return HardDrive
  return Network
}

function normalizeCustomTarget(input: string): { url: string; port: string } | null {
  const trimmed = input.trim()
  if (!trimmed) return null
  if (/^\d{1,5}$/.test(trimmed)) {
    const portNum = Number(trimmed)
    if (portNum < 1 || portNum > 65535) return null
    return { url: `http://127.0.0.1:${portNum}`, port: String(portNum) }
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  try {
    const parsed = new URL(withScheme)
    return {
      url: parsed.toString(),
      port: extractPort(parsed.toString(), parsed.protocol === 'https:' ? '443' : '80'),
    }
  } catch {
    return null
  }
}

export function ServiceStatusModal({ onClose }: { onClose: () => void }) {
  const { language } = useTranslation()
  const locale = localeFor(language)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [running, setRunning] = useState(true)
  const [rows, setRows] = useState<ServiceRow[]>([])
  const [healthResult, setHealthResult] = useState<SystemHealthProbeResult | null>(null)
  const [lastChecked, setLastChecked] = useState<string | null>(null)

  const [customTarget, setCustomTarget] = useState('8080')
  const [probingCustom, setProbingCustom] = useState(false)
  const [customResult, setCustomResult] = useState<{
    url: string
    port: string
    probe: PortProbeResult
  } | null>(null)
  const [customError, setCustomError] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  const collectDiagnostics = useCallback(async () => {
    const backendOrigin = API_BASE_URL.replace(/\/api\/v1\/?$/, '')
    const backendPort = extractPort(API_BASE_URL, '8000')

    const [health, modelsRes, configsRes] = await Promise.all([
      fetchSystemHealth(5000),
      fetchLLMModels(true, language).catch((): LLMModelsResponse | null => null),
      fetchLLMProviderConfigs().catch((): LLMProviderConfig[] | null => null),
    ])

    const formatAvailableModels = (provider: LLMModelsResponse['providers'][number]): string => {
      const count = provider.models?.length ?? 0
      const base = `${count} model${count === 1 ? '' : 's'} available`
      const hasCompatibilityMetadata = (provider.models || []).some(
        m => typeof m.language_compatible === 'boolean'
      )
      if (!requiresExplicitModelCompatibility(language) && !hasCompatibilityMetadata) return base
      const compatible = (provider.models || []).filter(m => m.language_compatible === true).length
      return `${base} · ${compatible} compatible`
    }

    const configMap = new Map<string, LLMProviderConfig>()
    for (const cfg of configsRes ?? []) {
      configMap.set(cfg.provider, cfg)
    }

    const providerMap = new Map(
      (modelsRes?.providers ?? []).map(provider => [provider.provider, provider])
    )

    const ollamaUrl = configMap.get('ollama')?.base_url || 'http://127.0.0.1:11434'
    const llamaCppUrl = configMap.get('llama_cpp')?.base_url || 'http://127.0.0.1:8080/v1'
    const whisperUrl = 'http://127.0.0.1:9000/docs'

    const [ollamaProbe, llamaCppProbe, whisperProbe] = await Promise.all([
      probePortEndpoint(`${ollamaUrl.replace(/\/+$/, '')}/api/tags`, 2500),
      probePortEndpoint(
        llamaCppUrl.replace(/\/+$/, '').endsWith('/v1')
          ? `${llamaCppUrl.replace(/\/+$/, '')}/models`
          : `${llamaCppUrl.replace(/\/+$/, '')}/v1/models`,
        2500
      ),
      probePortEndpoint(whisperUrl, 2500),
    ])

    const nextRows: ServiceRow[] = []

    // 1. FireForm Backend API
    const backendState: DiagnosticState = !health.data
      ? 'unreachable'
      : health.ok && health.data.status === 'healthy'
        ? 'connected'
        : health.ok
          ? 'degraded'
          : 'unreachable'

    nextRows.push({
      id: 'backend',
      name: 'FireForm Backend API',
      category: 'core',
      port: backendPort,
      endpoint: `${backendOrigin}/api/v1/health`,
      state: backendState,
      latencyMs: health.latencyMs,
      portReachable: health.statusCode !== null,
      detail: health.data
        ? `Status: ${health.data.status} · v${health.data.version ?? '?'} · Uptime ${formatUptime(health.data.uptime_seconds)}`
        : health.error || 'Backend unreachable',
    })

    // 2. Database (from /health)
    const db = health.data?.components?.database
    nextRows.push({
      id: 'database',
      name: 'Database',
      category: 'infra',
      port: db?.status === 'healthy' ? '5432 / SQLite' : '5432',
      endpoint: 'Backend-managed connection',
      state: !health.data
        ? 'unreachable'
        : db?.status === 'healthy'
          ? 'connected'
          : db?.status === 'degraded'
            ? 'degraded'
            : 'unreachable',
      latencyMs: db?.response_time_ms ?? null,
      portReachable: db ? db.status === 'healthy' : null,
      detail: !health.data
        ? 'Cannot inspect database while backend is unreachable'
        : db?.detail || (db?.status === 'healthy' ? 'Query check (SELECT 1) passed' : 'Database check failed'),
    })

    // 3. Ollama
    const ollamaProvider = providerMap.get('ollama')
    const ollamaPort = extractPort(ollamaUrl, '11434')
    const ollamaState: DiagnosticState = ollamaProvider
      ? ollamaProvider.available
        ? 'connected'
        : ollamaProbe.reachable
          ? 'degraded'
          : 'unreachable'
      : ollamaProbe.reachable
        ? 'connected'
        : 'unreachable'

    nextRows.push({
      id: 'ollama',
      name: 'Ollama LLM',
      category: 'llm',
      port: ollamaPort,
      endpoint: ollamaUrl,
      state: ollamaState,
      latencyMs: ollamaProbe.latencyMs,
      portReachable: ollamaProbe.reachable,
      detail: ollamaProvider?.available
        ? formatAvailableModels(ollamaProvider)
        : ollamaProvider?.detail ||
          (ollamaProbe.reachable
            ? `Port ${ollamaPort} is listening (${ollamaProbe.detail})`
            : `Port ${ollamaPort} unreachable (${ollamaProbe.detail})`),
    })

    // 4. llama.cpp
    const llamaCppProvider = providerMap.get('llama_cpp')
    const llamaCppPort = extractPort(llamaCppUrl, '8080')
    const llamaCppState: DiagnosticState = llamaCppProvider
      ? llamaCppProvider.available
        ? 'connected'
        : llamaCppProbe.reachable
          ? 'degraded'
          : 'unreachable'
      : llamaCppProbe.reachable
        ? 'connected'
        : 'unreachable'

    nextRows.push({
      id: 'llama_cpp',
      name: 'llama.cpp Server',
      category: 'llm',
      port: llamaCppPort,
      endpoint: llamaCppUrl,
      state: llamaCppState,
      latencyMs: llamaCppProbe.latencyMs,
      portReachable: llamaCppProbe.reachable,
      detail: llamaCppProvider?.available
        ? formatAvailableModels(llamaCppProvider)
        : llamaCppProvider?.detail ||
          (llamaCppProbe.reachable
            ? `Port ${llamaCppPort} is listening (${llamaCppProbe.detail})`
            : `Port ${llamaCppPort} unreachable (${llamaCppProbe.detail})`),
    })

    // 5. Whisper ASR
    const whisper = health.data?.components?.whisper
    const whisperDisabled = Boolean(whisper?.detail && /disabled/i.test(whisper.detail))
    const whisperLocal = Boolean(whisper?.detail && /local whisper/i.test(whisper.detail))
    const whisperState: DiagnosticState = whisperDisabled
      ? 'disabled'
      : whisper?.status === 'healthy'
        ? 'connected'
        : whisperProbe.reachable
          ? 'degraded'
          : 'unreachable'

    nextRows.push({
      id: 'whisper',
      name: 'Whisper ASR',
      category: 'infra',
      port: whisperLocal ? 'in-process' : '9000',
      endpoint: whisperLocal ? 'Local Whisper engine' : 'http://127.0.0.1:9000',
      state: whisperState,
      latencyMs: whisper?.response_time_ms ?? whisperProbe.latencyMs,
      portReachable: whisperLocal ? whisper?.status === 'healthy' : whisperProbe.reachable,
      detail:
        whisper?.detail ||
        (whisper?.status === 'healthy'
          ? 'Whisper sidecar healthy'
          : whisperProbe.reachable
            ? `Port 9000 is listening (${whisperProbe.detail})`
            : `Port 9000 unreachable (${whisperProbe.detail})`),
    })

    // 6. Other configured LLM providers (OpenAI, Gemini, Anthropic, Custom)
    for (const providerName of ['openai', 'gemini', 'anthropic', 'custom'] as const) {
      const cfg = configMap.get(providerName)
      const prov = providerMap.get(providerName)
      if (!cfg?.configured && !prov) continue
      const endpoint = cfg?.base_url || 'Default provider API'
      const port = cfg?.base_url ? extractPort(cfg.base_url, '443') : '443'
      const state: DiagnosticState =
        cfg && !cfg.enabled
          ? 'disabled'
          : prov?.available
            ? 'connected'
            : 'unreachable'
      nextRows.push({
        id: providerName,
        name: `${providerName.charAt(0).toUpperCase()}${providerName.slice(1)} LLM`,
        category: 'llm',
        port,
        endpoint,
        state,
        detail:
          prov?.detail ||
          (prov?.available
            ? `${prov.models.length} model${prov.models.length === 1 ? '' : 's'} available`
            : cfg?.enabled === false
              ? 'Provider disabled'
              : 'Not reachable'),
      })
    }

    // 7. Storage (from /health)
    const storage = health.data?.components?.storage
    nextRows.push({
      id: 'storage',
      name: 'Local Storage',
      category: 'infra',
      port: 'disk',
      endpoint: 'FIREFORM_DATA_DIR',
      state: !health.data
        ? 'unreachable'
        : storage?.status === 'healthy'
          ? 'connected'
          : 'unreachable',
      detail:
        typeof storage?.disk_free_gb === 'number'
          ? `${storage.disk_free_gb} GB free`
          : storage?.detail || 'Storage status unavailable',
    })

    return { health, rows: nextRows }
  }, [language])

  useEffect(() => {
    let cancelled = false
    void collectDiagnostics().then(result => {
      if (cancelled) return
      setHealthResult(result.health)
      setRows(result.rows)
      setLastChecked(new Date().toLocaleTimeString(locale))
      setRunning(false)
    })
    return () => {
      cancelled = true
    }
  }, [collectDiagnostics, locale])

  const handleRefresh = async () => {
    setRunning(true)
    const result = await collectDiagnostics()
    setHealthResult(result.health)
    setRows(result.rows)
    setLastChecked(new Date().toLocaleTimeString(locale))
    setRunning(false)
  }

  const handleProbeCustom = async (event: React.FormEvent) => {
    event.preventDefault()
    setCustomError('')
    const parsed = normalizeCustomTarget(customTarget)
    if (!parsed) {
      setCustomError('Enter a valid port (1-65535) or URL (e.g. http://127.0.0.1:8080/v1/models).')
      return
    }
    setProbingCustom(true)
    const probe = await probePortEndpoint(parsed.url, 3000)
    setCustomResult({ url: parsed.url, port: parsed.port, probe })
    setProbingCustom(false)
  }

  const connectedCount = rows.filter(r => r.state === 'connected').length
  const totalCheckable = rows.filter(r => r.state !== 'disabled').length

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="service-analyzer-title"
      className="m-auto h-[min(86vh,740px)] w-[min(780px,calc(100vw-32px))] max-w-none overflow-hidden rounded-2xl border border-zinc-200 bg-white p-0 text-zinc-900 shadow-2xl backdrop:bg-zinc-950/50"
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-zinc-200 px-6 py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-700">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="service-analyzer-title" className="text-base font-semibold">
                Service Status Analyzer
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 truncate">
                Live port reachability, backend component health, and LLM provider diagnostics.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => void handleRefresh()}
              disabled={running}
            >
              <RefreshCw className={cn('w-3.5 h-3.5', running && 'animate-spin')} />
              <span>Refresh</span>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onClose} autoFocus>
              Close
            </Button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Summary Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs">
            <div className="flex items-center gap-3">
              <span className="font-semibold text-zinc-800">
                {running
                  ? 'Running diagnostics…'
                  : `${connectedCount} / ${totalCheckable} active services connected`}
              </span>
              {healthResult?.data?.version && (
                <span className="text-zinc-500">Backend v{healthResult.data.version}</span>
              )}
              {typeof healthResult?.data?.uptime_seconds === 'number' && (
                <span className="text-zinc-500">
                  Uptime {formatUptime(healthResult.data.uptime_seconds)}
                </span>
              )}
            </div>
            <span className="text-zinc-500">
              {lastChecked ? `Last checked at ${lastChecked}` : 'Checking…'}
            </span>
          </div>

          {/* Services & Ports Table */}
          <div className="overflow-hidden rounded-xl border border-zinc-200">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/80 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  <th className="px-4 py-2.5">Service</th>
                  <th className="px-4 py-2.5">Port</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Latency</th>
                  <th className="px-4 py-2.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-xs">
                {rows.map(row => {
                  const badge = statusBadge(row.state)
                  const BadgeIcon = badge.Icon
                  const Icon = rowIcon(row.id)
                  return (
                    <tr key={row.id} className="hover:bg-zinc-50/60">
                      <td className="px-4 py-3 align-top">
                        <div className="flex items-center gap-2 font-medium text-zinc-800">
                          <Icon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span>{row.name}</span>
                        </div>
                        <div className="mt-0.5 pl-5.5 font-mono text-[11px] text-zinc-400 break-all">
                          {row.endpoint}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-zinc-700 whitespace-nowrap">
                        {row.port}
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                            badge.classes
                          )}
                        >
                          <BadgeIcon
                            className={cn('w-3 h-3', row.state === 'checking' && 'animate-spin')}
                          />
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-zinc-600 whitespace-nowrap">
                        {typeof row.latencyMs === 'number' ? `${row.latencyMs} ms` : '—'}
                      </td>
                      <td className="px-4 py-3 align-top text-zinc-600 break-words max-w-xs">
                        {row.detail}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Custom Port / Endpoint Probe */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 space-y-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-600">
                Quick Port / Endpoint Probe
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Test any local port (e.g. <code className="font-mono">8080</code>,{' '}
                <code className="font-mono">11434</code>, <code className="font-mono">9000</code>) or full HTTP URL.
              </p>
            </div>
            <form onSubmit={handleProbeCustom} className="flex items-center gap-2">
              <input
                type="text"
                value={customTarget}
                onChange={e => setCustomTarget(e.target.value)}
                placeholder="8080 or http://127.0.0.1:8080/v1/models"
                className="flex-1 bg-white border border-zinc-200 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
              />
              <Button type="submit" variant="outline" size="sm" disabled={probingCustom}>
                {probingCustom ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Probing…
                  </>
                ) : (
                  'Test port'
                )}
              </Button>
            </form>
            {customError && <p className="text-xs text-rose-600">{customError}</p>}
            {customResult && (
              <div
                className={cn(
                  'rounded-lg border px-3 py-2 text-xs flex items-center justify-between gap-3',
                  customResult.probe.reachable
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                )}
              >
                <div className="font-mono break-all">
                  :{customResult.port} ({customResult.url}) —{' '}
                  {customResult.probe.reachable ? 'Reachable' : 'Unreachable'} (
                  {customResult.probe.detail})
                </div>
                <span className="font-mono shrink-0">{customResult.probe.latencyMs} ms</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </dialog>
  )
}
