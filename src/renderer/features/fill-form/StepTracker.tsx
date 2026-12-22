import { Check } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useTranslation } from '../../lib/i18n'

/** Choose forms → Fill forms → Review → Export. `step` is 1-4, or 5 when all are done. */
export function StepTracker({ step }: { step: number }) {
  const { t } = useTranslation()
  const names = [t.fillForms.stepChoose, t.fillForms.stepFill, t.fillForms.stepReview, t.fillForms.stepExport]

  return (
    <ol
      aria-label={t.fillForms.progressLabel}
      className="flex items-center justify-center px-3 py-3.5 border-b border-zinc-200 bg-white flex-shrink-0"
    >
      {names.map((name, index) => {
        const number = index + 1
        const done = number < step
        const current = number === step
        return (
          <li
            key={name}
            aria-current={current ? 'step' : undefined}
            className={cn(
              'flex items-center gap-2 text-sm font-semibold',
              current ? 'text-zinc-900' : done ? 'text-zinc-700' : 'text-zinc-500'
            )}
          >
            {index > 0 && <span aria-hidden className="w-6 sm:w-12 h-px bg-zinc-300 mx-2 sm:mx-3" />}
            <span
              className={cn(
                'w-7 h-7 rounded-full border-2 grid place-items-center text-[13px]',
                current && 'bg-zinc-900 border-zinc-900 text-white',
                done && 'bg-green-50 border-green-200 text-green-800',
                !current && !done && 'border-zinc-300'
              )}
            >
              {done ? <Check className="w-4 h-4" strokeWidth={3} /> : number}
            </span>
            <span className="hidden sm:inline whitespace-nowrap">{name}</span>
          </li>
        )
      })}
    </ol>
  )
}
