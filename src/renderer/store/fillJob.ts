// One background fill at a time. The job lives in the global store so
// switching menu tabs does not lose its progress, result, or failure.
export interface FillJob {
  id: number
  templateId: number
  templateName: string
  narrativeText: string
  status: 'running' | 'success' | 'error'
  outputPath: string | null
  error: string
  startedAt: number
  completedAt: number | null
  indicatorDismissed: boolean
}

export function createFillJob(
  id: number,
  templateId: number,
  templateName: string,
  narrativeText: string,
  startedAt: number
): FillJob {
  return {
    id,
    templateId,
    templateName,
    narrativeText,
    status: 'running',
    outputPath: null,
    error: '',
    startedAt,
    completedAt: null,
    indicatorDismissed: false,
  }
}

export function canStartFillJob(job: FillJob | null): boolean {
  return job === null || job.status !== 'running'
}

export function completeFillJob(
  job: FillJob | null,
  id: number,
  outputPath: string,
  completedAt: number
): FillJob | null {
  if (!job || job.id !== id || job.status !== 'running') return null
  return { ...job, status: 'success', outputPath, error: '', completedAt, indicatorDismissed: false }
}

export function failFillJob(
  job: FillJob | null,
  id: number,
  error: string,
  completedAt: number
): FillJob | null {
  if (!job || job.id !== id || job.status !== 'running') return null
  return { ...job, status: 'error', error, completedAt, indicatorDismissed: false }
}

// A late completion must never overwrite a different template opened since.
export function shouldApplyFillResult(job: FillJob | null, activeTemplateId: number | null): boolean {
  return Boolean(job && job.status === 'success' && job.outputPath && job.templateId === activeTemplateId)
}
