import { describe, expect, it } from 'vitest'
import { cleanTrim, inTrim, parseClock, rangeText, trimRange, trimmed } from '../src/shared/trim'
import { toMarkdownFile } from '../src/shared/exportNotes'
import type { Meeting, Segment } from '../src/shared/types'

const meeting: Meeting = {
  id: 'm1', title: 'Planning', startedAt: new Date(2026, 4, 4, 10).getTime(), endedAt: null, eventId: null, app: null,
  attendees: [], state: 'done', language: null, titleSource: 'user',
}
const seg = (startMs: number, text: string, speaker: string | null = null): Segment => ({ id: startMs, meetingId: 'm1', track: 'them', startMs, endMs: startMs + 1000, text, speaker })
const lines = [seg(0, 'Before the call.'), seg(60_000, 'The call starts.'), seg(120_000, 'Inside.'), seg(240_000, 'After the call.')]

describe('trim range', () => {
  it('a meeting without a range is the whole meeting', () => {
    expect(trimRange({})).toBeNull()
    expect(trimmed(lines, null)).toEqual(lines)
  })
  it('keeps the lines that start inside the range', () => {
    const range = trimRange({ startMs: 60_000, endMs: 180_000 })
    expect(range).toEqual({ startMs: 60_000, endMs: 180_000 })
    expect(trimmed(lines, range).map((l) => l.text)).toEqual(['The call starts.', 'Inside.'])
    expect(inTrim(lines[0], range)).toBe(false)
    expect(inTrim(lines[2], range)).toBe(true)
  })
  it('cleans what was typed: no range when it covers everything, a backwards range is dropped', () => {
    expect(cleanTrim({ startMs: 0, endMs: null })).toEqual({ startMs: null, endMs: null })
    expect(cleanTrim({ startMs: 3000, endMs: 1000 })).toEqual({ startMs: null, endMs: null })
    expect(cleanTrim({ startMs: 3000, endMs: 6000 })).toEqual({ startMs: 3000, endMs: 6000 })
  })
  it('reads minutes:seconds and shows them back in the existing format', () => {
    expect(parseClock('1:05')).toBe(65_000)
    expect(parseClock('1:01:05')).toBe(3_665_000)
    expect(parseClock('1:75')).toBeNull()
    expect(parseClock('words')).toBeNull()
    expect(rangeText(65_000)).toBe('1:05')
    expect(rangeText(3_665_000)).toBe('1:01:05')
  })
})

describe('exports', () => {
  it('Markdown has only the lines in the range', () => {
    const file = toMarkdownFile({ ...meeting, trimStartMs: 60_000, trimEndMs: 180_000 }, 'notes', lines)
    expect(file).toContain('The call starts.')
    expect(file).toContain('Inside.')
    expect(file).not.toContain('Before the call.')
    expect(file).not.toContain('After the call.')
  })
  it('an older meeting without a range exports every line', () => {
    const file = toMarkdownFile(meeting, 'notes', lines)
    for (const line of lines) expect(file).toContain(line.text)
  })
})
