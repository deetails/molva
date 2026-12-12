/**
 * Russian transcript cleanup for numbers and sums. Speech to text writes sums the way they were said ("восемь тысяч
 * рублей") or splits a figure with a sentence stop ("8. 000"), and both read badly. Only sums that are certain are
 * written with digits; dates, phone numbers and prose counts are left alone, and nothing changes the meaning.
 */

const UNITS: Record<string, number> = {
  ноль: 0, один: 1, одна: 1, одно: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9,
}
const TEENS: Record<string, number> = {
  десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15,
  шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19,
}
const TENS: Record<string, number> = {
  двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90,
}
const HUNDREDS: Record<string, number> = {
  сто: 100, двести: 200, триста: 300, четыреста: 400, пятьсот: 500, шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900,
}
const SCALES: Record<string, number> = {
  тысяча: 1_000, тысячи: 1_000, тысяч: 1_000, тысячу: 1_000, тысячью: 1_000,
  миллион: 1_000_000, миллиона: 1_000_000, миллионов: 1_000_000, миллионы: 1_000_000, миллиону: 1_000_000,
  миллиард: 1_000_000_000, миллиарда: 1_000_000_000, миллиардов: 1_000_000_000, миллиарды: 1_000_000_000,
}
const RUBLES = /^(?:₽|руб(?:\.|лей|ля|ль|лю|лями|лях)?|р\.?|rub(?:les?)?)$/iu

/** "8 000": digits in groups of three, without a decimal or a sentence stop inside the figure */
export function groupDigits(n: number): string {
  if (!Number.isFinite(n)) return String(n)
  const whole = Math.trunc(Math.abs(n))
  const groups = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return n < 0 ? `-${groups}` : groups
}

/** A word that is part of a spoken Russian number, and the value it adds at this place */
function groupValue(words: string[]): { value: number; used: number } | null {
  let value = 0, used = 0, seen = false
  for (const word of words) {
    const w = word.toLowerCase()
    if (HUNDREDS[w] !== undefined) { value += HUNDREDS[w]; used++; seen = true }
    else if (TENS[w] !== undefined) { value += TENS[w]; used++; seen = true }
    else if (TEENS[w] !== undefined) { value += TEENS[w]; used++; seen = true }
    else if (UNITS[w] !== undefined) { value += UNITS[w]; used++; seen = true }
    else break
  }
  return seen ? { value, used } : null
}

/**
 * The sums and spoken figures in a line, made readable: "восемь тысяч рублей" and "8 тысяч рублей" become
 * "8 000 ₽", "пятьдесят тысяч" becomes "50 000", and a figure split by a stop is joined ("8. 000 ₽" -> "8 000 ₽").
 * Dates, phones ("+7 999 123-45-67"), times and "30 долларов" are kept as they are.
 */
export function normalizeNumbers(text: string): string {
  if (!text) return text
  // a figure broken by a sentence stop before a currency: 8. 000 ₽ / 8, 000 руб.
  let out = text.replace(/(\d{1,3})[.,]\s+(?=(\d{3})(?:\s|$|₽|руб))/gi, '$1 ')
  out = out.replace(/(\d{1,3})[.,](?=\d{3}\s*(?:₽|руб))/gi, '$1 ')

  // digit sums: 1000 рублей -> 1 000 ₽; an already grouped 8 000 рублей -> 8 000 ₽
  out = out.replace(/(\d[\d\u00a0\u202f ]{0,20}\d|\d+)\s*(₽|руб(?:\.|лей|ля|ль|лю|лями|лях)?|р\.?)(?![\p{L}])/giu, (whole, digits: string) => {
    const plain = digits.replace(/[\u00a0\u202f ]/g, '')
    if (!/^\d+$/.test(plain)) return whole
    const value = Number(plain)
    // a sum already readable (8 ₽, 8 000 ₽) is kept exactly as typed
    if (value < 1000 && !/[ \u00a0\u202f]/.test(digits)) return whole
    return `${groupDigits(value)} ₽`
  })

  // spoken figures with a scale word: "восемь тысяч", "пятьдесят тысяч рублей"
  out = out.replace(SPOKEN, (whole, words: string, currency?: string) => {
    const value = spoken(words)
    if (value === null) return whole
    return currency ? `${groupDigits(value)} ₽` : groupDigits(value)
  })

  // digits with a scale word: "8 тысяч рублей" -> 8 000 ₽
  out = out.replace(/(?<![\d.,])(\d{1,3}(?:[\u00a0\u202f ]\d{3})+|\d+)\s+(тысяч[а-я]*|миллион[а-я]*|миллиард[а-я]*)(?:\s+(₽|руб(?:\.|лей|ля|ль|лю|лями|лях)?|р\.?))?(?![\p{L}])/giu,
    (whole, digits: string, scale: string, currency?: string) => {
      const n = Number(digits.replace(/[\u00a0\u202f ]/g, ''))
      const plain = scale.toLowerCase()
      const factor = plain.startsWith('миллиард') ? 1_000_000_000 : plain.startsWith('миллион') ? 1_000_000 : 1_000
      const value = n * factor
      return currency ? `${groupDigits(value)} ₽` : groupDigits(value)
    })
  return out
}

const NUMBER_WORDS = [...Object.keys(UNITS), ...Object.keys(TEENS), ...Object.keys(TENS), ...Object.keys(HUNDREDS)].sort((a, b) => b.length - a.length)
const SCALE_WORDS = Object.keys(SCALES).sort((a, b) => b.length - a.length)
const GROUP = `(?:${NUMBER_WORDS.join('|')})(?:\\s+(?:${NUMBER_WORDS.join('|')})){0,3}`
const SPOKEN = new RegExp(`(?<![\\p{L}\\d])(${GROUP}\\s+(?:${SCALE_WORDS.join('|')})(?:\\s+${GROUP})?)(?:\\s+(₽|руб(?:\\.|лей|ля|ль|лю|лями|лях)?|р\\.?))?`, 'giu')

/** the value of a spoken group of number words before a scale, and the group after it */
function spoken(phrase: string): number | null {
  const words = phrase.toLowerCase().split(/\s+/)
  const at = words.findIndex((w) => SCALES[w] !== undefined)
  if (at < 0) return null
  const before = groupValue(words.slice(0, at))
  const after = groupValue(words.slice(at + 1))
  return (before?.value ?? 1) * SCALES[words[at]] + (after?.value ?? 0)
}

