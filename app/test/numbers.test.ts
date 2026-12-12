import { describe, expect, it } from 'vitest'
import { groupDigits, normalizeNumbers } from '../src/main/numbers'

const cases: Array<[string, string]> = [
  ['восемь тысяч рублей', '8 000 ₽'],
  ['пятьдесят тысяч', '50 000'],
  ['восемь тысяч двести рублей', '8 200 ₽'],
  ['8 тысяч рублей', '8 000 ₽'],
  ['1000 рублей', '1 000 ₽'],
  ['8 000 ₽', '8 000 ₽'],
  ['8.000 ₽', '8 000 ₽'],
  ['двадцать пять тысяч рублей', '25 000 ₽'],
  ['восемь человек', 'восемь человек'],
  ['1,5 миллиона', '1,5 миллиона'],
  ['30 долларов', '30 долларов'],
  ['Встреча 8 марта 2026 года', 'Встреча 8 марта 2026 года'],
  ['29.10.2026', '29.10.2026'],
  ['+7 999 123-45-67', '+7 999 123-45-67'],
  ['звонок в 14:30', 'звонок в 14:30'],
  ['Встреча 8 марта 2026 года, 8 000 ₽', 'Встреча 8 марта 2026 года, 8 000 ₽'],
]

describe('normalizeNumbers', () => {
  for (const [input, output] of cases) it(`${input} -> ${output}`, () => expect(normalizeNumbers(input)).toBe(output))
  it('groups digits with spaces and never with a decimal point', () => {
    expect(groupDigits(8000)).toBe('8 000')
    expect(groupDigits(1_500_000)).toBe('1 500 000')
  })
  it('is idempotent on a line it already wrote', () => {
    for (const [, output] of cases) expect(normalizeNumbers(output)).toBe(output)
  })
})
