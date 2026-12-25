import { useEffect, useId, useRef, useState } from 'react'
import { Info } from 'lucide-react'
import { cn } from '../lib/utils'

/**
 * Small "(i)" info button that reveals a short explanation on hover, focus, or click.
 * Stops click propagation so it can safely sit next to a <label> control.
 */
export function InfoTooltip({
  text,
  label = 'More information',
  className,
}: {
  text: string
  label?: string
  className?: string
}) {
  const [pinned, setPinned] = useState(false)
  const [hovered, setHovered] = useState(false)
  const containerRef = useRef<HTMLSpanElement>(null)
  const tooltipId = useId()
  const open = pinned || hovered

  useEffect(() => {
    if (!pinned) return
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setPinned(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPinned(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [pinned])

  return (
    <span
      ref={containerRef}
      className={cn('relative inline-flex items-center', className)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onClick={event => {
          event.preventDefault()
          event.stopPropagation()
          setPinned(prev => !prev)
        }}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        className={cn(
          'inline-flex h-4 w-4 items-center justify-center rounded-full text-zinc-400 transition-colors hover:text-zinc-700 focus:outline-none focus:ring-2 focus:ring-zinc-400 cursor-pointer',
          pinned && 'text-zinc-800'
        )}
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={tooltipId}
          role="tooltip"
          onClick={event => {
            event.preventDefault()
            event.stopPropagation()
          }}
          className="absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-lg border border-zinc-200 bg-zinc-900 px-3 py-2 text-[11px] font-normal leading-relaxed text-zinc-100 shadow-lg"
        >
          {text}
        </div>
      )}
    </span>
  )
}
