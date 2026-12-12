import { describe, expect, it } from 'vitest'
import { cleanRussianLatinNoise, isRussianMeeting, isShortLatinNoise, withoutRussianLatinNoise } from '../src/main/asr/latinNoise'

describe('short Latin insertions on a Russian meeting', () => {
  it.each(['Mm-hmm', 'Okay', 'Ohh', 'Yeah', 'Yep', 'Done', 'Oh, I\'m not gonn', 'Hmm.', 'Thank you.'])('drops %s', (text) => {
    expect(isShortLatinNoise(text)).toBe(true)
    expect(cleanRussianLatinNoise(text)).toBe('')
  })
  it.each([
    ['Grok Bot', 'Grok Bot'],
    ['Используем Grok Bot для запуска.', 'Используем Grok Bot для запуска.'],
    ['Visual Studio Code и Nordvik', 'Visual Studio Code и Nordvik'],
    ['Это длинная английская фраза для проверки.', 'Это длинная английская фраза для проверки.'],
    ['This is a whole English sentence that must stay.', 'This is a whole English sentence that must stay.'],
  ])('keeps a meaningful term or a longer phrase: %s', (text, kept) => {
    expect(isShortLatinNoise(text)).toBe(false)
    expect(cleanRussianLatinNoise(text)).toBe(kept)
  })
  it('removes an interjection beside Russian words but keeps the Russian', () => {
    expect(cleanRussianLatinNoise('Okay, давайте начнём с бюджета.')).toBe('давайте начнём с бюджета.')
    expect(cleanRussianLatinNoise('Бюджет утвердили, Mm-hmm, во вторник.')).toBe('Бюджет утвердили, во вторник.')
  })
  it('filters lines only when the meeting is Russian: an English meeting keeps real English speech', () => {
    const lines = [{ text: 'Mm-hmm' }, { text: 'Grok Bot' }, { text: 'Yeah, that works.' }]
    expect(withoutRussianLatinNoise(lines).map((l) => l.text)).toEqual(['Grok Bot', 'Yeah, that works.'])
    expect(isRussianMeeting('ru')).toBe(true)
    expect(isRussianMeeting('Russian')).toBe(true)
    expect(isRussianMeeting('en')).toBe(false)
    expect(isRussianMeeting('english')).toBe(false)
  })
})
