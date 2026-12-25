import { useT } from '../i18n'
import { moveClip } from '../lib/clip'
import type { Clip } from '../lib/types'

function clock(sec: number): string {
  const t = Math.max(0, Math.round(sec * 10))
  const m = Math.floor(t / 600)
  return `${m}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}.${t % 10}`
}

/** Choose the part of a sound recording to download: a start and an end. */
export default function TrimControl({ duration, value, onChange }: {
  duration: number
  value: Clip | null
  onChange: (next: Clip | null) => void
}) {
  const { t } = useT()
  if (duration < 1) return null
  const { from, to } = value ?? { from: 0, to: duration }
  const row = (end: 'from' | 'to', label: string, at: number) => (
    <label className="flex items-center gap-3 text-sm text-slate-700 dark:text-slate-300">
      <span className="w-12 shrink-0">{label}</span>
      <input
        type="range"
        min={0}
        max={duration}
        step={0.1}
        value={at}
        onChange={e => {
          // The range's top can sit a step short of the real end.
          const v = Number(e.target.value)
          onChange(moveClip(value, duration, end, end === 'to' && duration - v < 0.1 ? duration : v))
        }}
        aria-valuetext={clock(at)}
        className="min-w-0 flex-1 accent-orange-600"
      />
      <span className="w-16 shrink-0 text-right tabular-nums">{clock(at)}</span>
    </label>
  )
  return (
    <details className="mt-4" data-testid="trim">
      <summary className="cursor-pointer text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{t('Trim')}</summary>
      <div className="mt-2 space-y-2">
        {row('from', t('Start'), from)}
        {row('to', t('End'), to)}
        {value && (
          <button type="button" className="u-btn u-btn--quiet u-btn--sm" onClick={() => onChange(null)}>
            {t('Keep it all')}
          </button>
        )}
      </div>
    </details>
  )
}
