import { useEffect, useMemo, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { Loader2, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { previewFormPdf, type FieldBox, type FormField, type FormValues } from '../../lib/api'
import { useTranslation } from '../../lib/i18n'
import { cn } from '../../lib/utils'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2]
const PAGE_GAP = 12
const EMPTY_BOXES: FieldBox[] = []

interface PdfPreviewProps {
  templateId: number
  values: FormValues
  // Where the focused field is drawn; outlined and scrolled into view
  highlight: FieldBox[]
  // Optional interactive field-mapping mode (used by Studio)
  interactiveFields?: FormField[]
  selectedFieldName?: string | null
  onSelectFieldName?: (name: string) => void
  className?: string
}

/**
 * The form as it will be exported: the backend writes `values` into the template
 * and the pages are drawn here with pdf.js, so a field can be outlined exactly
 * where it sits. The outline is an overlay; it is never part of the PDF.
 * Mount with `key={templateId}` so switching forms starts clean.
 */
export function PdfPreview({
  templateId,
  values,
  highlight,
  interactiveFields,
  selectedFieldName = null,
  onSelectFieldName,
  className,
}: PdfPreviewProps) {
  const { t } = useTranslation()
  const scroller = useRef<HTMLDivElement>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fitWidth, setFitWidth] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [attempt, setAttempt] = useState(0)
  const shown = useRef(false)

  // First load is immediate; later ones wait until typing pauses
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const data = await previewFormPdf(templateId, values, controller.signal)
        const loaded = await pdfjs.getDocument({ data }).promise
        if (controller.signal.aborted) return void loaded.destroy()
        shown.current = true
        setPdf(loaded)
        setError(null)
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message)
      }
    }, shown.current ? 350 : 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [templateId, values, attempt])

  useEffect(() => () => void pdf?.destroy(), [pdf])

  // Pages fill the pane's width, so they follow the window as it is resized
  useEffect(() => {
    const pane = scroller.current
    if (!pane) return
    const measure = () => setFitWidth(Math.max(240, pane.clientWidth - 2 * PAGE_GAP))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])

  // In interactive mode derive active boxes from interactiveFields so callers don't duplicate them
  const activeHighlight = useMemo(
    () =>
      interactiveFields
        ? selectedFieldName
          ? interactiveFields.find(f => f.name === selectedFieldName)?.boxes ?? EMPTY_BOXES
          : EMPTY_BOXES
        : highlight,
    [interactiveFields, selectedFieldName, highlight]
  )

  // Bring the outlined field to the middle of the pane, on whichever page it is
  const highlightKey = [
    selectedFieldName ?? '',
    ...activeHighlight.map(b => `${b.page}:${b.x}:${b.y}:${b.w}:${b.h}`),
  ].join('|')
  useEffect(() => {
    if (activeHighlight.length === 0) return
    const pane = scroller.current
    const target = pane?.querySelector<HTMLElement>('[data-field-highlight]')
    if (!pane || !target) return
    const paneBox = pane.getBoundingClientRect()
    const box = target.getBoundingClientRect()
    pane.scrollTo({
      top: pane.scrollTop + box.top - paneBox.top - (pane.clientHeight - box.height) / 2,
      left: pane.scrollLeft + box.left - paneBox.left - (pane.clientWidth - box.width) / 2,
      behavior: 'smooth',
    })
  }, [highlightKey, activeHighlight.length, pdf, zoom])

  const step = ZOOM_STEPS.indexOf(zoom)
  return (
    <div className={cn('relative flex-1 min-h-0 flex flex-col bg-white border-t border-zinc-300', className)}>
      <div
        ref={scroller}
        className="flex-1 min-h-0 overflow-auto [scrollbar-gutter:stable] bg-zinc-50"
        style={{ padding: PAGE_GAP }}
      >
        {error ? (
          <div role="alert" className="m-6 space-y-2 text-sm text-red-700">
            <p>{t.fillForms.previewFailed} {error}</p>
            <Button variant="outline" size="sm" onClick={() => setAttempt(attempt + 1)}>
              {t.fillForms.retry}
            </Button>
          </div>
        ) : !pdf ? (
          <p className="m-6 flex items-center gap-2 text-sm text-zinc-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            {t.fillForms.loadingPreview}
          </p>
        ) : (
          Array.from({ length: pdf.numPages }, (_, index) => (
            <PdfPage
              key={index}
              pdf={pdf}
              index={index}
              width={Math.round(fitWidth * zoom)}
              boxes={interactiveFields ? EMPTY_BOXES : activeHighlight.filter(box => box.page === index)}
              interactiveFields={interactiveFields}
              selectedFieldName={selectedFieldName}
              onSelectFieldName={onSelectFieldName}
            />
          ))
        )}
      </div>

      <div className="absolute right-4 bottom-3 flex items-center gap-1 rounded-lg border border-zinc-200 bg-white/95 p-1 shadow-sm">
        <Button
          variant="ghost"
          size="icon"
          title={t.fillForms.zoomOut}
          aria-label={t.fillForms.zoomOut}
          disabled={step <= 0}
          onClick={() => setZoom(ZOOM_STEPS[step - 1]!)}
        >
          <ZoomOut className="w-4 h-4" />
        </Button>
        <span className="w-10 text-center text-xs font-mono text-zinc-600">{Math.round(zoom * 100)}%</span>
        <Button
          variant="ghost"
          size="icon"
          title={t.fillForms.zoomIn}
          aria-label={t.fillForms.zoomIn}
          disabled={step >= ZOOM_STEPS.length - 1}
          onClick={() => setZoom(ZOOM_STEPS[step + 1]!)}
        >
          <ZoomIn className="w-4 h-4" />
        </Button>
      </div>
    </div>
  )
}

interface PdfPageProps {
  pdf: PDFDocumentProxy
  index: number
  // CSS pixels
  width: number
  boxes: FieldBox[]
  interactiveFields?: FormField[]
  selectedFieldName?: string | null
  onSelectFieldName?: (name: string) => void
}

function PdfPage({
  pdf,
  index,
  width,
  boxes,
  interactiveFields,
  selectedFieldName,
  onSelectFieldName,
}: PdfPageProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // Height over width; US Letter until the real page has been read
  const [shape, setShape] = useState(11 / 8.5)

  useEffect(() => {
    if (!width) return
    let cancelled = false
    let task: RenderTask | undefined
    pdf
      .getPage(index + 1)
      .then(page => {
        if (cancelled) return
        const natural = page.getViewport({ scale: 1 })
        setShape(natural.height / natural.width)
        const viewport = page.getViewport({ scale: (width * window.devicePixelRatio) / natural.width })
        // Draw off-screen first, so the page on screen never flashes blank between updates
        const buffer = document.createElement('canvas')
        buffer.width = viewport.width
        buffer.height = viewport.height
        task = page.render({ canvasContext: buffer.getContext('2d')!, viewport })
        return task.promise.then(() => {
          if (cancelled || !canvas.current) return
          canvas.current.width = buffer.width
          canvas.current.height = buffer.height
          canvas.current.getContext('2d')!.drawImage(buffer, 0, 0)
        })
      })
      .catch(() => {
        // Cancelled, or this preview was replaced by a newer one
      })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [pdf, index, width])

  return (
    <div
      className="relative mx-auto bg-white border border-zinc-300 shadow-sm"
      style={{ width, height: Math.round(width * shape), marginBottom: PAGE_GAP }}
    >
      <canvas ref={canvas} className="block w-full h-full" />
      {interactiveFields ? (
        interactiveFields.flatMap(field => {
          const isSelected = Boolean(selectedFieldName && field.name === selectedFieldName)
          return field.boxes
            .filter(box => box.page === index)
            .map((box, i) => {
              const style = {
                left: `${box.x * 100}%`,
                top: `${box.y * 100}%`,
                width: `${box.w * 100}%`,
                height: `${box.h * 100}%`,
              }
              const overlayClass = cn(
                'absolute rounded-[2px] transition-colors',
                isSelected
                  ? 'z-20 bg-blue-500/20 outline outline-2 outline-blue-600 ring-2 ring-blue-500/30'
                  : 'z-10 bg-blue-500/5 border border-blue-500/40 hover:bg-blue-500/15 hover:border-blue-600',
                onSelectFieldName
                  ? 'cursor-pointer focus-visible:z-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700 focus-visible:outline-offset-1'
                  : 'pointer-events-none'
              )
              const sharedProps = {
                'data-field-highlight': isSelected ? '' : undefined,
                'data-pdf-field-name': field.name,
                className: overlayClass,
                style,
              }
              if (onSelectFieldName) {
                return (
                  <button
                    key={`${field.name}-${i}`}
                    type="button"
                    aria-label={field.label || field.name}
                    aria-pressed={isSelected}
                    title={field.label || field.name}
                    onClick={() => onSelectFieldName(field.name)}
                    {...sharedProps}
                  />
                )
              }
              return <div key={`${field.name}-${i}`} {...sharedProps} />
            })
        })
      ) : (
        boxes.map((box, i) => (
          <div
            key={i}
            data-field-highlight
            className="absolute rounded-[2px] bg-blue-500/10 outline outline-2 outline-blue-600 pointer-events-none"
            style={{
              left: `${box.x * 100}%`,
              top: `${box.y * 100}%`,
              width: `${box.w * 100}%`,
              height: `${box.h * 100}%`,
            }}
          />
        ))
      )}
    </div>
  )
}
