import { useState, useEffect, useRef } from 'react'
import {
  FileText,
  ExternalLink,
  Eye,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react'
import { Button } from '../../components/ui/button'
import { resolvePreviewUrl } from '../../lib/api'
import { cn, withPdfViewerParams } from '../../lib/utils'
import { useTranslation } from '../../lib/i18n'
import type { Template } from '../../types'

interface DocumentViewerProps {
  template: Template | null
  fields: Array<{ name: string; type: string; key?: string }>
  pdfPath?: string | null
  filledPdfPath?: string | null
  onFileSelect?: (file: File) => void
  isFilling?: boolean
  lastFillTime?: number
}

export function DocumentViewer({
  template,
  pdfPath,
  filledPdfPath = null,
  onFileSelect,
  isFilling = false,
  lastFillTime = 0,
}: DocumentViewerProps) {
  const { t } = useTranslation()
  const [blankUrl, setBlankUrl] = useState<string>('')
  const [filledUrl, setFilledUrl] = useState<string>('')
  const [frameUrl, setFrameUrl] = useState<string>('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isPreviewLoading, setIsPreviewLoading] = useState(false)
  const activeBlobUrlRef = useRef<string | null>(null)

  const [displayMode, setDisplayMode] = useState<'filled' | 'blank'>('blank')
  const [isFadingInFilled, setIsFadingInFilled] = useState(false)

  const [filledFadeReady, setFilledFadeReady] = useState(true)
  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const readAnimationsEnabled = () => {
    if (typeof window === 'undefined') return true
    try {
      return window.localStorage.getItem('ff-animations') !== 'off'
    } catch {
      return true
    }
  }

  const prevLastFillTimeRef = useRef<number>(0)

  const documentFileName =
    pdfPath?.split(/[\\/]/).pop() ||
    template?.pdf_path?.split(/[\\/]/).pop() ||
    template?.name ||
    'No document selected'

  const isFilledAvailable = Boolean(filledUrl && blankUrl && filledUrl !== blankUrl)
  const isDocumentAvailable = Boolean(frameUrl || blankUrl)

  // Resolve the blank template PDF.
  useEffect(() => {
    let cancelled = false
    const rawTemplatePath = template?.pdf_path

    Promise.resolve().then(async () => {
      if (!rawTemplatePath?.trim()) {
        if (!cancelled) {
          setBlankUrl('')
          setIsPreviewLoading(false)
        }
        return
      }

      if (!cancelled) {
        setIsPreviewLoading(true)
        setLoadError(null)
      }

      try {
        const url = await resolvePreviewUrl(rawTemplatePath.trim())

        if (cancelled) return

        if (url) {
          setBlankUrl(url)
        } else {
          setLoadError('Unable to create a preview for this template.')
          setIsPreviewLoading(false)
        }
      } catch (err: unknown) {
        if (cancelled) return

        setLoadError(
          err instanceof Error ? err.message : 'Error loading template preview.',
        )
        setIsPreviewLoading(false)
      }
    })

    return () => {
      cancelled = true
    }
  }, [template?.pdf_path])

  const loadPdf = async (path: string) => {
    setLoadError(null)
    setIsPreviewLoading(true)
    setFrameUrl('')

    try {
      const url = await resolvePreviewUrl(path)

      if (url) {
        setFrameUrl(url)

        const isFilled = Boolean(
          filledPdfPath && path.trim() === filledPdfPath.trim(),
        )

        if (isFilled) {
          setFilledUrl(url)
          setDisplayMode('filled')
        } else {
          setBlankUrl(url)
          setFilledUrl('')
          setDisplayMode('blank')
        }
      } else {
        setLoadError(`Unable to preview PDF: ${path}`)
        setIsPreviewLoading(false)
      }
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Error loading PDF preview.',
      )
      setIsPreviewLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false

    Promise.resolve().then(() => {
      if (cancelled) return

      if (pdfPath?.trim()) {
        void loadPdf(pdfPath.trim())
      } else {
        setFrameUrl('')
        setFilledUrl('')
        setLoadError(null)
        setIsPreviewLoading(false)
      }
    })

    return () => {
      cancelled = true
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfPath])

  // Fade in the filled PDF after a successful fill.
  useEffect(() => {
    if (lastFillTime > 0 && lastFillTime !== prevLastFillTimeRef.current) {
      prevLastFillTimeRef.current = lastFillTime
      setDisplayMode('filled')

      const animate = readAnimationsEnabled() && !prefersReducedMotion
      setIsFadingInFilled(animate)

      if (animate) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setFilledFadeReady(false)
        requestAnimationFrame(() =>
          requestAnimationFrame(() => setFilledFadeReady(true)),
        )
      } else {
        setFilledFadeReady(true)
      }
    }
  }, [lastFillTime, prefersReducedMotion])

  const handleLocalFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current)
    }

    const blobUrl = URL.createObjectURL(file)
    activeBlobUrlRef.current = blobUrl

    setFrameUrl(blobUrl)
    setBlankUrl(blobUrl)
    setFilledUrl('')
    setDisplayMode('blank')
    setLoadError(null)
    setIsPreviewLoading(true)

    onFileSelect?.(file)

    // Allow selecting the same file again.
    e.target.value = ''
  }

  useEffect(() => {
    return () => {
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current)
      }
    }
  }, [])

  const handlePreviewLoad = () => {
    setIsPreviewLoading(false)
    setLoadError(null)
  }

  const handlePreviewError = () => {
    setIsPreviewLoading(false)
    setLoadError('The PDF preview could not be loaded. Try uploading the file again.')
  }

  const handleOpenExternal = () => {
    const activeUrl =
      displayMode === 'filled' && filledUrl
        ? filledUrl
        : blankUrl || frameUrl

    if (activeUrl) {
      window.open(activeUrl, '_blank')
    }
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-zinc-100 overflow-hidden border-r border-zinc-200 font-sans">
      {/* Document toolbar */}
      <div className="min-h-[60px] bg-white border-b border-zinc-200 px-4 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 flex-shrink-0">
        <div className="flex items-center gap-3 min-w-0 flex-1 basis-40">
          <div className="w-9 h-9 rounded-lg bg-zinc-100 flex items-center justify-center flex-shrink-0">
            <FileText className="w-5 h-5 text-zinc-700" />
          </div>

          <div className="min-w-0">
            <p
              className="text-sm font-semibold text-zinc-900 truncate"
              title={documentFileName}
            >
              {documentFileName}
            </p>

            <div className="flex items-center gap-1.5 mt-0.5">
              {loadError ? (
                <>
                  <AlertCircle className="w-3 h-3 text-red-600 flex-shrink-0" />
                  <span className="text-xs text-red-700">Preview unavailable</span>
                </>
              ) : isPreviewLoading ? (
                <>
                  <Loader2 className="w-3 h-3 text-blue-600 animate-spin flex-shrink-0" />
                  <span className="text-xs text-zinc-600">Loading preview…</span>
                </>
              ) : isDocumentAvailable ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 flex-shrink-0" />
                  <span className="text-xs text-zinc-600">
                    {displayMode === 'filled' && isFilledAvailable
                      ? 'Filled document'
                      : 'Blank template'}
                  </span>
                </>
              ) : (
                <span className="text-xs text-zinc-500">No document loaded</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Explicit blank / filled comparison controls */}
          {isFilledAvailable && (
            <div
              className="flex items-center rounded-lg border border-zinc-200 bg-zinc-100 p-1"
              role="group"
              aria-label="Choose PDF version"
            >
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setDisplayMode('blank')}
                aria-pressed={displayMode === 'blank'}
                className={cn(
                  'h-7 px-2.5 text-xs',
                  displayMode === 'blank'
                    ? 'bg-white text-zinc-900 shadow-sm hover:bg-white'
                    : 'text-zinc-600 hover:text-zinc-900',
                )}
              >
                Blank
              </Button>

              <Button
                variant="ghost"
                size="xs"
                onClick={() => setDisplayMode('filled')}
                aria-pressed={displayMode === 'filled'}
                className={cn(
                  'h-7 px-2.5 text-xs',
                  displayMode === 'filled'
                    ? 'bg-white text-zinc-900 shadow-sm hover:bg-white'
                    : 'text-zinc-600 hover:text-zinc-900',
                )}
              >
                Filled
              </Button>
            </div>
          )}

          {isDocumentAvailable && (
            <div
              className="flex items-center rounded-lg border border-zinc-200 bg-zinc-100 p-1"
              role="group"
              aria-label="Choose PDF version"
            >
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setDisplayMode('blank')}
                aria-pressed={displayMode === 'blank'}
                className={cn(
                  'h-7 px-2.5 text-xs',
                  displayMode === 'blank'
                    ? 'bg-white text-zinc-900 shadow-sm hover:bg-white'
                    : 'text-zinc-600 hover:text-zinc-900',
                )}
              >
                Blank
              </Button>

              <Button
                variant="ghost"
                size="xs"
                disabled={!isFilledAvailable}
                onClick={() => setDisplayMode('filled')}
                aria-pressed={displayMode === 'filled'}
                className={cn(
                  'h-7 px-2.5 text-xs',
                  displayMode === 'filled' && isFilledAvailable
                    ? 'bg-white text-zinc-900 shadow-sm hover:bg-white'
                    : 'text-zinc-600 hover:text-zinc-900',
                )}
              >
                Filled
              </Button>
            </div>
          )}
          {frameUrl && (
            <Button
              variant="outline"
              size="xs"
              onClick={handleOpenExternal}
              className="text-zinc-700 hover:text-zinc-900 bg-white text-[11px] h-7"
            >
              <ExternalLink className="w-3 h-3 mr-1" />
              {t.studio.openExternal}
            </Button>
          )}
        </div>
      </div>

      {/* PDF viewport */}
      <div className="flex-1 bg-zinc-200/60 p-3 overflow-hidden flex items-center justify-center relative">
        {loadError ? (
          <div className="text-center p-8 max-w-md space-y-3 bg-white border border-red-200 rounded-xl shadow-sm">
            <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6 text-red-600" />
            </div>

            <div>
              <p className="text-sm font-semibold text-zinc-900">
                Unable to preview this PDF
              </p>
              <p className="text-xs text-zinc-600 mt-1 break-words">
                {loadError}
              </p>
            </div>

            <label className="cursor-pointer inline-flex items-center gap-2 px-3 py-2 rounded-md bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium transition-colors">
              <Upload className="w-3.5 h-3.5" />
              Upload PDF again
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={handleLocalFileChange}
              />
            </label>
          </div>
        ) : isDocumentAvailable ? (
          <div
            className={cn(
              'relative w-full h-full bg-white rounded-md shadow-sm border border-zinc-300 overflow-hidden transition-all duration-700',
              isFadingInFilled && 'animate-fill-glow ring-2 ring-emerald-500/50',
            )}
            onAnimationEnd={e => {
              if (e.target === e.currentTarget) setIsFadingInFilled(false)
            }}
          >
            {isFilledAvailable ? (
              <>
                {/* Blank template layer */}
                {blankUrl && (
                  <iframe
                    id="blankPdfFrame"
                    title="Blank Template PDF"
                    src={withPdfViewerParams(blankUrl)}
                    onLoad={handlePreviewLoad}
                    onError={handlePreviewError}
                    className={cn(
                      'absolute inset-0 w-full h-full border-0 bg-white transition-opacity duration-500',
                      displayMode === 'blank'
                        ? 'opacity-100 z-10 pointer-events-auto'
                        : 'opacity-0 pointer-events-none z-0',
                    )}
                  />
                )}

                {/* Filled PDF layer */}
                {filledUrl && (
                  <iframe
                    id="filledPdfFrame"
                    title="Filled Document PDF"
                    src={withPdfViewerParams(filledUrl)}
                    onLoad={handlePreviewLoad}
                    onError={handlePreviewError}
                    className={cn(
                      'absolute inset-0 w-full h-full border-0 bg-white transition-opacity duration-500',
                      displayMode === 'filled' && filledFadeReady
                        ? 'opacity-100 z-20 pointer-events-auto'
                        : 'opacity-0 pointer-events-none z-0',
                    )}
                  />
                )}
              </>
            ) : (
              <iframe
                id="documentPdfFrame"
                title="Template Document PDF Viewer"
                src={withPdfViewerParams(frameUrl || blankUrl)}
                onLoad={handlePreviewLoad}
                onError={handlePreviewError}
                className="w-full h-full border-0 bg-white"
              />
            )}

            {/* PDF loading indicator */}
            {isPreviewLoading && (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-white/80 backdrop-blur-[2px]">
                <div className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3 shadow-lg">
                  <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />
                  <div>
                    <p className="text-sm font-medium text-zinc-900">
                      Loading PDF preview
                    </p>
                    <p className="text-xs text-zinc-500">
                      Preparing your document…
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Fill animation */}
            {isFilling && (
              <>
                <div className="absolute inset-x-0 h-1 pointer-events-none z-30 animate-scanline bg-gradient-to-r from-transparent via-blue-500 to-transparent shadow-[0_0_20px_#3b82f6]" />

                <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
                  <div className="bg-zinc-950/90 text-white backdrop-blur-md px-4 py-2.5 rounded-xl shadow-2xl border border-zinc-800 flex items-center gap-3">
                    <Loader2 className="w-4 h-4 text-emerald-400 animate-spin flex-shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-zinc-100">
                        Filling the form…
                      </p>
                      <p className="text-[10px] text-zinc-400">
                        Reading your narrative and filling in the fields
                      </p>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        ) : (
          /* Empty state */
          <div className="text-center p-8 max-w-md space-y-4 bg-white border border-dashed border-zinc-300 rounded-xl shadow-sm">
            <div className="w-14 h-14 rounded-full bg-zinc-100 flex items-center justify-center mx-auto">
              <Eye className="w-7 h-7 text-zinc-500" />
            </div>

            <div>
              <p className="text-base font-semibold text-zinc-900">
                Your document preview will appear here
              </p>
              <p className="text-sm text-zinc-600 mt-1 leading-relaxed">
                Select an existing template from the panel on the right, or
                upload a PDF to start creating a new template.
              </p>
            </div>

            <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-sm font-medium shadow-sm transition-colors">
              <Upload className="w-4 h-4" />
              Upload a PDF
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={handleLocalFileChange}
              />
            </label>

            <p className="text-xs text-zinc-500">
              PDF files only
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

