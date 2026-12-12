import { describe, expect, it } from 'vitest'
import { isLong, splitLong } from '../src/shared/formatTranscript'
import { toPlainText, transcriptDoc } from '../src/shared/exportNotes'
import { docToMd } from '../src/shared/markdown'
import type { Segment } from '../src/shared/types'

const long = Array.from({ length: 60 }, (_, i) => `Point number ${i} was discussed in detail.`).join(' ')

describe('splitting long lines', () => {
  it('leaves a short line as it is', () => {
    expect(splitLong('A short line.', 0, 4000)).toEqual([{ text: 'A short line.', startMs: 0 }])
  })
  it('cuts a long monologue at sentences with a timecode at least each minute', () => {
    expect(isLong(long, 0, 300_000)).toBe(true)
    const parts = splitLong(long, 0, 300_000)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.map((p) => p.text).join(' ')).toBe(long)
    for (let i = 1; i < parts.length; i++) expect(parts[i].startMs - parts[i - 1].startMs).toBeLessThanOrEqual(60_000)
  })
  it('does not cut a short turn even when it runs long on the clock', () => {
    expect(splitLong('Yes. Fine.', 0, 200_000)).toEqual([{ text: 'Yes. Fine.', startMs: 0 }])
  })
  it('shows the inner timecodes in the copied transcript and the Markdown file', () => {
    const seg: Segment = { id: 1, meetingId: 'm1', track: 'them', startMs: 0, endMs: 300_000, text: long, speaker: 'Maya' }
    const text = toPlainText(docToMd(transcriptDoc([seg])))
    expect(text).toMatch(/^Maya \(0:00\)\n/)
    expect(text).toMatch(/\[0:4\d\] /)
  })
})

describe('run-on lines', () => {
  it('cuts a very long line with no sentence stops by words, still with timecodes', () => {
    const text = Array.from({ length: 260 }, (_, i) => `word${i}`).join(' ')
    const parts = splitLong(text, 0, 600_000)
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.map((p) => p.text).join(' ')).toBe(text)
    for (let i = 1; i < parts.length; i++) expect(parts[i].startMs - parts[i - 1].startMs).toBeLessThanOrEqual(60_000)
  })
})
