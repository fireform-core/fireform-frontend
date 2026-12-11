import { useCallback, useEffect, useState } from 'react'
import {
    Activity,
    AlertCircle,
    Clock3,
    Cpu,
    Database,
    HardDrive,
    Mic,
    RefreshCw,
} from 'lucide-react'

import {
    fetchSystemHealth,
    type HealthComponent,
    type HealthState,
    type SystemHealthResponse,
} from '../../lib/api'

import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '../../components/ui/card'

import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'

function statusVariant(status: HealthState) {
    switch (status) {
        case 'healthy':
            return 'success' as const
        case 'degraded':
            return 'amber' as const
        case 'unhealthy':
            return 'destructive' as const
    }
}

function StatusBadge({ status }: { status: HealthState }) {
    return (
        <Badge variant={statusVariant(status)}>
            {status.charAt(0).toUpperCase() + status.slice(1)}
        </Badge>
    )
}

function formatUptime(seconds?: number) {
    if (seconds === undefined) return 'Unavailable'

    const days = Math.floor(seconds / 86400)
    const hours = Math.floor((seconds % 86400) / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)

    return `${days}d ${hours}h ${minutes}m`
}

function HealthMetric({
    label,
    value,
}: {
    label: string
    value?: string | number
}) {
    if (value === undefined || value === '') return null

    return (
        <div className="flex justify-between gap-4 text-xs">
            <span className="text-zinc-500">{label}</span>
            <span className="text-zinc-700 font-medium text-right">{value}</span>
        </div>
    )
}

function ServiceCard({
    title,
    description,
    icon: Icon,
    component,
    children,
}: {
    title: string
    description: string
    icon: React.ElementType
    component: HealthComponent
    children?: React.ReactNode
}) {
    return (
        <Card>
            <CardHeader className="flex flex-row items-start justify-between space-y-0">
                <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-zinc-100 p-2">
                        <Icon className="h-4 w-4 text-zinc-600" />
                    </div>
                    <div>
                        <CardTitle>{title}</CardTitle>
                        <CardDescription className="mt-1">{description}</CardDescription>
                    </div>
                </div>
                {title === 'Whisper' && /disabled/i.test(component.detail || '') ? (
                    <Badge variant="secondary">Disabled</Badge>
                ) : (
                    <StatusBadge status={component.status} />
                )}
            </CardHeader>

            <CardContent className="space-y-2">
                <HealthMetric
                    label="Response time"
                    value={
                        component.response_time_ms !== undefined
                            ? `${component.response_time_ms} ms`
                            : undefined
                    }
                />

                <HealthMetric label="Provider" value={component.provider} />
                <HealthMetric label="Model" value={component.model_loaded} />
                <HealthMetric
                    label="Provider version"
                    value={component.provider_version}
                />
                <HealthMetric
                    label="Free disk space"
                    value={
                        component.disk_free_gb !== undefined
                            ? `${component.disk_free_gb.toFixed(2)} GB`
                            : undefined
                    }
                />

                {component.current_load && (
                    <>
                        <HealthMetric
                            label="Active requests"
                            value={component.current_load.active_requests}
                        />
                        <HealthMetric
                            label="Queued requests"
                            value={component.current_load.queued_requests}
                        />
                    </>
                )}

                {component.detail && (
                    <p className="border-t border-zinc-100 pt-2 text-xs text-zinc-500">
                        {component.detail}
                    </p>
                )}

                {children}
            </CardContent>
        </Card>
    )
}

export function AdvancedSettings() {
    const [health, setHealth] = useState<SystemHealthResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null)

    const refreshHealth = useCallback(async () => {
        setLoading(true)
        setError('')

        try {
            const result = await fetchSystemHealth()
            setHealth(result)
            setLastRefreshed(new Date())
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Unable to retrieve system health.'
            )
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        const controller = new AbortController()

        const loadHealth = async () => {
            try {
                setError('')
                const result = await fetchSystemHealth()
                setHealth(result)
                setLastRefreshed(new Date())
            } catch (err) {
                if (controller.signal.aborted) return

                setError(
                    err instanceof Error
                        ? err.message
                        : 'Unable to retrieve system health.'
                )
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false)
                }
            }
        }

        void loadHealth()

        return () => controller.abort()
    }, [])

    const components = health?.components

    return (
        <section>
            <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-zinc-400" />
                    <h2 className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">
                        Advanced Settings
                    </h2>
                </div>

                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void refreshHealth()}
                    disabled={loading}
                >
                    <RefreshCw className={`mr-2 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                    Refresh
                </Button>
            </div>

            <Card>
                <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <CardTitle>System Health</CardTitle>
                            <CardDescription className="mt-1">
                                Live status of your backend services and infrastructure.
                            </CardDescription>
                        </div>

                        {error ? (
                            <Badge variant="destructive">Unavailable</Badge>
                        ) : health ? (
                            <StatusBadge status={health.status} />
                        ) : null}
                        {error && health && (
                            <p className="text-xs text-amber-700">
                                Showing the last successful health check. Service statuses may be outdated.
                            </p>
                        )}
                    </div>
                </CardHeader>

                <CardContent className="space-y-3">
                    {loading && !health && (
                        <p className="text-xs text-zinc-500">Checking system health...</p>
                    )}

                    {error && (
                        <div
                            role="alert"
                            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
                        >
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    {health && (
                        <>
                            <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-zinc-500">
                                <span>Version: {health.version}</span>
                                <span>Uptime: {formatUptime(health.uptime_seconds)}</span>
                                {lastRefreshed && (
                                    <span className="flex items-center gap-1">
                                        <Clock3 className="h-3 w-3" />
                                        Updated: {lastRefreshed.toLocaleTimeString()}
                                    </span>
                                )}
                            </div>

                            {!components && (
                                <p className="text-xs text-amber-700">
                                    Component-level health information is unavailable.
                                </p>
                            )}
                        </>
                    )}

                    {!health && !loading && !error && (
                        <p className="text-xs text-zinc-500">
                            No health information available.
                        </p>
                    )}
                </CardContent>
            </Card>

            {components && (
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                    <ServiceCard
                        title="Database"
                        description="Database connectivity"
                        icon={Database}
                        component={components.database}
                    />

                    <ServiceCard
                        title="LLM Provider"
                        description="AI provider connectivity"
                        icon={Cpu}
                        component={components.llm}
                    />

                    <ServiceCard
                        title="Whisper"
                        description="Voice transcription service"
                        icon={Mic}
                        component={components.whisper}
                    />

                    <ServiceCard
                        title="Storage"
                        description="Local storage availability"
                        icon={HardDrive}
                        component={components.storage}
                    />
                </div>
            )}
        </section>
    )
}
