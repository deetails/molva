import { describe, expect, it } from 'vitest'
import { enhancePrompt, finalizeSummary, formatTimecode, summaryPrompt, themLabel, transcriptText } from '../src/main/notes/enhance'
import type { Segment } from '../src/shared/types'

const seg = (track: 'me' | 'them', startMs: number, text: string, speaker: string | null = null): Segment =>
  ({ id: startMs, meetingId: 'm', track, startMs, endMs: startMs + 1000, text, speaker })

describe('a summary written in Russian', () => {
  const transcript = `[0:00:10] Вы: Обсудим запуск.
[0:02:03] ${themLabel('ru')}: Используем Grok Bot.`
  const prompt = enhancePrompt({ title: 'Запуск', attendees: [], mine: '', transcript, language: 'Russian', locale: 'ru', speakerLabel: themLabel('ru') })

  it('names unnamed lines in Russian, not "Them"', () => {
    expect(themLabel('ru')).toBe('Собеседники')
    expect(prompt).toContain('Собеседники: Используем Grok Bot.')
    expect(prompt).toContain('"Собеседники" is not a name')
  })
  it('asks for a timecode on every bullet and keeps brand names as spelled', () => {
    expect(prompt).toContain('h:mm:ss')
    expect(prompt).toContain('Grok Bot')
    expect(prompt).toContain('Never invent a timecode')
  })
  it('forbids "ты" and has a localized decisions block before next steps', () => {
    expect(prompt).toMatch(/Never address a participant with "ты" or "Ты"/)
    expect(prompt).toContain('## Решения и договорённости')
    expect(prompt).toContain('before "## Next steps"')
  })
  it('keeps the meeting\'s key outcomes and leaves out passing third parties and small talk', () => {
    expect(prompt).toContain('Do not invent names or bring in third parties mentioned only in passing')
    expect(prompt).toContain('Keep every key outcome')
  })
  it('part summaries get the same timestamps, brand and label rules', () => {
    const p = summaryPrompt(transcript, 1, 'Russian', 'ru', themLabel('ru'))
    expect(p).toContain('Собеседники')
    expect(p).toContain('h:mm:ss')
    expect(p).toContain('### Решения и договорённости')
  })
})

describe('the last pass over a summary', () => {
  it('replaces a leaked "Them" and an English decisions heading in Russian notes', () => {
    const md = '## Итоги\nThem: согласовали запуск.\n## Decisions and agreements\n- [0:01:02] Запуск во вторник.'
    expect(finalizeSummary(md, 'ru', 'Собеседники')).toBe('## Итоги\nСобеседники: согласовали запуск.\n## Решения и договорённости\n- [0:01:02] Запуск во вторник.')
  })
  it('leaves English notes and real brand names alone', () => {
    const md = '## Summary\n- [0:01:02] Them and Grok Bot agree.'
    expect(finalizeSummary(md, 'en', 'Them')).toBe(md)
    expect(finalizeSummary('## Итог\n- Grok Bot остаётся.', 'ru', 'Собеседники')).toBe('## Итог\n- Grok Bot остаётся.')
  })
})

describe('transcript timestamps', () => {
  it('formats h:mm:ss and puts each turn\'s time in front', () => {
    expect(formatTimecode(3_723_000)).toBe('1:02:03')
    expect(formatTimecode(5_000)).toBe('0:00:05')
    expect(transcriptText([seg('me', 0, 'Начали.'), seg('them', 3_723_000, 'Готово.')], { label: 'Собеседники', timestamps: true }))
      .toBe('[0:00:00] You: Начали.\n[1:02:03] Собеседники: Готово.')
  })
})
