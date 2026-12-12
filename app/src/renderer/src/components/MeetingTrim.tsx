import { useEffect, useState } from 'react'
import { RotateCcw } from './Icons'
import { t } from '../../../shared/i18n'
import { parseClock, rangeText, trimRange, type Trim } from '../../../shared/trim'

/**
 * Meeting range: the recording often starts before the call and runs on after it. This panel leaves the beginning
 * and/or the end out of the summary and exports. Every line stays in the transcript; the range is only a filter.
 */
export function MeetingTrim({ trim, onSet, regenerable, onRegenerate }: {
  trim?: Trim
  onSet: (startMs: number | null, endMs: number | null) => void | Promise<void>
  regenerable?: boolean
  onRegenerate?: () => void
}) {
  const range = trimRange(trim ?? {})
  const [start, setStart] = useState(range ? rangeText(range.startMs) : '')
  const [end, setEnd] = useState(range?.endMs != null ? rangeText(range.endMs) : '')
  const [changed, setChanged] = useState(false)
  const [bad, setBad] = useState(false)
  useEffect(() => {
    const r = trimRange(trim ?? {})
    setStart(r ? rangeText(r.startMs) : '')
    setEnd(r?.endMs != null ? rangeText(r.endMs) : '')
  }, [trim?.startMs, trim?.endMs])
  const save = async () => {
    const s = start.trim() ? parseClock(start) : 0
    const e = end.trim() ? parseClock(end) : null
    if (s === null || e === undefined) { setBad(true); return }
    setBad(false)
    if (e !== null && e <= (s ?? 0)) { setBad(true); return }
    await onSet(s || null, e)
    setChanged(true)
  }
  const reset = async () => { setStart(''); setEnd(''); setBad(false); await onSet(null, null); setChanged(true) }
  const has = !!range
  return (
    <div data-testid="meeting-range" className="meeting-range">
      <div className="meeting-range-fields">
        <span className="meeting-range-label">{t('Meeting range')}</span>
        <label className="meeting-range-field">
          <span>{t('Start at')}</span>
          <input data-testid="meeting-range-start" value={start} placeholder="0:00" inputMode="numeric" spellCheck={false}
            onChange={(e) => { setStart(e.target.value); setBad(false) }} onBlur={() => void save()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        </label>
        <label className="meeting-range-field">
          <span>{t('End at')}</span>
          <input data-testid="meeting-range-end" value={end} placeholder="—" inputMode="numeric" spellCheck={false}
            onChange={(e) => { setEnd(e.target.value); setBad(false) }} onBlur={() => void save()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        </label>
        <button type="button" data-testid="meeting-range-reset" className="ghost-btn" disabled={!has} onClick={() => void reset()} title={t('Reset range')}>
          <RotateCcw size={12} aria-hidden="true" />{t('Reset range')}
        </button>
        {bad && <span role="status" className="meeting-range-error">{t('Use minutes:seconds, for example 12:30.')}</span>}
      </div>
      {has && <p className="meeting-range-note">{t('The beginning or end is left out of the summary, copies and exports. Lines stay in the transcript.')}</p>}
      {has && changed && regenerable && onRegenerate && (
        <p className="meeting-range-regenerate">
          {t('The range changed. Create a new summary to use it.')}
          <button type="button" data-testid="meeting-range-regenerate" className="workspace-button" onClick={onRegenerate}>{t('Regenerate')}</button>
        </p>
      )}
    </div>
  )
}
