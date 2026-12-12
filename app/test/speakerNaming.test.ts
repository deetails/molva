import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore, type Store } from '../src/main/store'
import { transcriptSpeaker } from '../src/shared/transcript'
import { setMineName } from '../src/shared/mineName'
import { toMarkdownFile } from '../src/shared/exportNotes'
import type { Meeting } from '../src/shared/types'

const dirs: string[] = []
const stores: Store[] = []
function fresh(): Store {
  const d = mkdtempSync(join(tmpdir(), 'yogurt-speakers-'))
  dirs.push(d)
  const s = openStore(join(d, 'yogurt.db'))
  stores.push(s)
  return s
}
afterEach(() => {
  stores.splice(0).forEach((s) => s.close())
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }))
  setMineName(() => '')
})

const base = { title: 'Sync', endedAt: null, eventId: null, app: null, attendees: [{ name: 'Анна Петрова', email: null }], state: 'done' as const }

describe('renaming a voice', () => {
  it('renames every line of that voice and keeps the colour order; reset goes back to Them', () => {
    const s = fresh()
    const m = s.createMeeting({ ...base, startedAt: 1000 })
    s.addSegments([
      { meetingId: m.id, track: 'them', startMs: 0, endMs: 1000, text: 'Hello', speaker: 'Speaker 1' },
      { meetingId: m.id, track: 'them', startMs: 2000, endMs: 3000, text: 'Again', speaker: 'Speaker 1' },
      { meetingId: m.id, track: 'them', startMs: 4000, endMs: 5000, text: 'Other', speaker: 'Speaker 2' },
    ])
    s.speakerOrder(m.id, 'Speaker 1')
    expect(s.renameSpeaker(m.id, 'Speaker 1', 'Анна Петрова')).toBe(true)
    expect(s.segments(m.id).filter((x) => x.speaker === 'Анна Петрова').map((x) => x.text)).toEqual(['Hello', 'Again'])
    expect(s.speakerOrder(m.id)).toContain('Анна Петрова')
    expect(s.renameSpeaker(m.id, 'Анна Петрова', null)).toBe(true)
    expect(s.segments(m.id).filter((x) => x.text !== 'Other').every((x) => x.speaker === null)).toBe(true)
  })
  it('finds nothing to rename for a voice it does not have', () => {
    const s = fresh()
    const m = s.createMeeting({ ...base, startedAt: 1000 })
    expect(s.renameSpeaker(m.id, 'Speaker 9', 'Иван')).toBe(false)
  })
  it('puts the new name into the Markdown transcript', () => {
    const s = fresh()
    const m = s.createMeeting({ ...base, startedAt: 1000 })
    s.addSegments([{ meetingId: m.id, track: 'them', startMs: 0, endMs: 1000, text: 'Hello', speaker: 'Speaker 1' }])
    s.renameSpeaker(m.id, 'Speaker 1', 'Анна Петрова')
    const meeting: Meeting = s.meeting(m.id)!
    expect(toMarkdownFile(meeting, 'notes', s.segments(m.id))).toContain('**Анна Петрова** (0:00)')
  })
})

describe('the person\'s own name instead of You', () => {
  it('uses the configured name on mic lines only', () => {
    expect(transcriptSpeaker({ track: 'me', speaker: 'me' })).toBe('You')
    setMineName(() => 'Иван')
    expect(transcriptSpeaker({ track: 'me', speaker: 'me' })).toBe('Иван')
    expect(transcriptSpeaker({ track: 'me', speaker: null })).toBe('Иван')
    expect(transcriptSpeaker({ track: 'them', speaker: null })).toBe('Them')
    expect(transcriptSpeaker({ track: 'them', speaker: 'Анна' })).toBe('Анна')
    // another voice in the room keeps its own name
    expect(transcriptSpeaker({ track: 'me', speaker: 'Speaker 2' })).toBe('Speaker 2')
  })
})
