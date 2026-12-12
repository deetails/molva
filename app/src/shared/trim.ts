/**
 * The part of a meeting that counts: the recording often starts before the call and runs on after it, so the person
 * can leave the beginning and/or the end out of the summary and every export. Nothing is deleted: the transcript keeps
 * every line, and a meeting without a range is the whole meeting.
 */

export type Trim = { startMs?: number | null; endMs?: number | null; /** the meeting's saved columns */ trimStartMs?: number | null; trimEndMs?: number | null }

export type TrimRange = { startMs: number; endMs: number | null }

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

/** The range saved on a meeting, or null when the whole meeting counts (an old meeting has none) */
export function trimRange(m: Trim): TrimRange | null {
  const startMs = finite(m.trimStartMs) ? m.trimStartMs : finite(m.startMs) ? m.startMs : 0
  const endMs = finite(m.trimEndMs) ? m.trimEndMs : finite(m.endMs) ? m.endMs : null
  if (startMs <= 0 && endMs === null) return null
  return { startMs, endMs }
}

/** The range as it is stored: nothing (the whole meeting) when it covers everything */
export function cleanTrim(trim: Trim | null | undefined): { startMs: number | null; endMs: number | null } {
  if (!trim) return { startMs: null, endMs: null }
  const startMs = finite(trim.startMs) ? Math.round(trim.startMs) : null
  const endMs = finite(trim.endMs) ? Math.round(trim.endMs) : null
  if (startMs === null && endMs === null) return { startMs: null, endMs: null }
  const s = startMs ?? 0
  if (endMs !== null && endMs <= s) return { startMs: null, endMs: null }
  return s <= 0 ? { startMs: null, endMs } : { startMs: s, endMs }
}

/** A line counts when it starts inside the range */
export function inTrim(line: { startMs: number }, range: TrimRange | null): boolean {
  if (!range) return true
  return line.startMs >= range.startMs && (range.endMs === null || line.startMs < range.endMs)
}

/** The lines that count, in order; the whole transcript without a range */
export function trimmed<T extends { startMs: number }>(lines: T[], range: TrimRange | null): T[] {
  return range ? lines.filter((line) => inTrim(line, range)) : lines
}

/** "m:ss" (h:mm:ss past the first hour) from a range the person typed in minutes and seconds */
export function parseClock(text: string): number | null {
  const long = /^\s*(\d+):(\d{1,2}):(\d{2})\s*$/.exec(text)
  if (long) {
    const h = Number(long[1]), min = Number(long[2]), sec = Number(long[3])
    return min > 59 || sec > 59 ? null : ((h * 60 + min) * 60 + sec) * 1000
  }
  const short = /^\s*(\d+):(\d{2})\s*$/.exec(text)
  if (!short) return null
  const min = Number(short[1]), sec = Number(short[2])
  return sec > 59 ? null : (min * 60 + sec) * 1000
}

/** What a person types for a moment: "m:ss", with hours past the first one */
export function rangeText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}
