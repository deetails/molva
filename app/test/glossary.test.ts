import { afterEach, describe, expect, it } from 'vitest'
import { addPair, cleanGlossary, glossaryPair } from '../src/shared/jargon'
import { respell, setGlossary, setJargon, setOwnerName } from '../src/main/vocab'

afterEach(() => { setGlossary(() => []); setJargon(() => []); setOwnerName(() => '') })
const none = { title: '', names: [], companies: [] }

describe('glossary pairs', () => {
  it('cleans replacements: blank sides, the same word, a repeated heard word and a list that is too long', () => {
    expect(glossaryPair('ворм софт', 'Wormsoft')).toEqual({ from: 'ворм софт', to: 'Wormsoft' })
    expect(glossaryPair('   ', 'Wormsoft')).toBeUndefined()
    expect(glossaryPair('x', 'x')).toBeUndefined()
    expect(cleanGlossary([{ from: 'ворм софт', to: 'Wormsoft' }, { from: 'Ворм софт', to: 'Wormsoft' }, { from: 1, to: 'x' }]))
      .toEqual([{ from: 'ворм софт', to: 'Wormsoft' }])
    let pairs: Array<{ from: string; to: string }> = []
    for (let i = 0; i < 120; i++) pairs = addPair(pairs, `word ${i}`, `Term${i}`)
    expect(pairs.length).toBeLessThanOrEqual(100)
  })
  it('replaces a heard phrase in any case and by whole words only', () => {
    const w = { ...none, glossary: [{ from: 'ворм софт', to: 'Wormsoft' }, { from: 'нейро трекер', to: 'Нейротрекер' }] }
    expect(respell('Ворм софт и нейро трекер здесь.', w)).toBe('Wormsoft и Нейротрекер здесь.')
    expect(respell('вормсофт не ворм софт.', w)).toBe('вормсофт не Wormsoft.')
  })
  it('spells the right side into the summary prompt as the right spelling', async () => {
    setGlossary(() => [{ from: 'ворм софт', to: 'Wormsoft' }])
    // meetingWords reads the provider; a synthetic meeting has no names, so only the glossary contributes
    const words = (await import('../src/main/vocab')).meetingWords({ title: '', titleSource: 'generic', attendees: [] })
    expect(words.jargon).toContain('Wormsoft')
    expect(words.glossary).toEqual([{ from: 'ворм софт', to: 'Wormsoft' }])
  })
  it('spells acronyms the person keeps in another case', () => {
    const w = { ...none, jargon: ['VPN', 'NDA'] }
    expect(respell('the vpn and the nda', w)).toBe('the VPN and the NDA')
  })
  it('applies in the same pass as the names and leaves everyday prose alone', () => {
    const w = { ...none, jargon: ['Stripe'] }
    expect(respell('a stripe of paint', w)).toBe('a stripe of paint')
  })
})
