/**
 * Short English insertions on a Russian meeting: a multilingual model reading a pause, a breath or a noise writes
 * "Mm-hmm", "Okay", "Yeah" or the start of a broken phrase ("Oh, I'm not gonn"). These are not what was said, so a
 * Russian meeting drops them. A Latin term or brand inside a Russian sentence, and any longer English span, stays.
 */

/** the usual interjections and one-word answers a model makes up on silence */
const DICTIONARY = new Set([
  'mm hmm', 'mmhmm', 'mhm', 'hmm', 'hm', 'uh huh', 'uhhuh', 'uh', 'um', 'er', 'ah', 'ahh', 'oh', 'ohh', 'ooh',
  'okay', 'ok', 'yeah', 'yea', 'yep', 'yup', 'yes', 'no', 'nope', 'right', 'sure', 'well', 'so', 'and', 'but',
  'done', 'alright', 'all right', 'exactly', 'got it', 'i see', 'thanks', 'thank you', 'sorry', 'bye', 'good',
  'great', 'nice', 'cool', 'wow', 'huh', 'haha', 'hello', 'hi',
])

/** a broken-off start of an English phrase, of the kind a model writes when the speech is cut */
const FRAGMENT = /^(?:(?:oh|ah|uh|um|well|and|so|but)[, ]+)?(?:i'?m|i am|we|you|it|that|this|they)?\s*(?:not\s+)?(?:gonn|gonna|going to|goin|want to|wanna|gotta|got to|tryin|trying)\b|^(?:oh|ah|uh|um)[, ]+(?:i'?m|i am|we|it)\b/i
/** a Latin run that ends in a contraction or a cut word: "... I'm not gonn" */
const CUT_END = /\b(?:gonn|gonna|goin|wanna|gotta|tryin|dont|doesnt|isnt|im|ive|youre|theyre|thats)$/i

const CYRILLIC = /\p{Script=Cyrillic}/u
const LATIN_WORD = /[A-Za-z]+(?:['’\-][A-Za-z]+)*/g
const RUN = /[A-Za-z]+(?:['’\-][A-Za-z]+)*(?:[ ,]+[A-Za-z]+(?:['’\-][A-Za-z]+)*)*/g

export const normalizeNoise = (s: string): string =>
  s.toLowerCase().replace(/[’]/g, "'").replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim()

export const latinWords = (s: string): string[] => s.match(LATIN_WORD) ?? []

/** a whole line that is only such a short insertion: nothing said worth keeping */
export function isShortLatinNoise(text: string): boolean {
  if (CYRILLIC.test(text)) return false
  const words = latinWords(text)
  if (!words.length || words.length > 4) return false
  const n = normalizeNoise(text)
  if (!n) return false
  return DICTIONARY.has(n) || FRAGMENT.test(text.trim()) || CUT_END.test(n)
}

/** a Latin run inside a line that is one of those insertions or a broken-off fragment */
function isNoiseRun(run: string): boolean {
  const words = latinWords(run)
  if (!words.length || words.length > 4) return false
  const n = normalizeNoise(run)
  if (!n) return true
  return DICTIONARY.has(n) || FRAGMENT.test(run.trim()) || CUT_END.test(n)
}

const tidy = (s: string): string =>
  s.replace(/\s+/g, ' ')
    .replace(/^[\s,;:.\-–—]+/, '')
    .replace(/\s+([,;:.!?…])/g, '$1')
    .replace(/,\s*,/g, ',').replace(/\(\s*[,)]/g, '')
    .trim()

/** A Russian line without its short English insertions; '' when nothing but those was there */
export function cleanRussianLatinNoise(text: string): string {
  if (isShortLatinNoise(text)) return ''
  if (!LATIN_WORD.test(text)) return text
  LATIN_WORD.lastIndex = 0
  const cleaned = tidy(text.replace(RUN, (run) => (isNoiseRun(run) ? ' ' : run)))
  if (!cleaned) return ''
  // the whole line could still be an insertion plus punctuation that was pulled off a Russian word
  return CYRILLIC.test(cleaned) || latinWords(cleaned).length > 4 || !isShortLatinNoise(cleaned) ? cleaned : ''
}

/** whether a meeting's language is Russian (a code, a locale or whisper's name) */
export const isRussianMeeting = (language: string | null | undefined): boolean => {
  const l = (language ?? '').trim().toLowerCase()
  return l === 'ru' || l.startsWith('ru-') || l.startsWith('ru_') || l === 'russian'
}

/** the lines of a Russian meeting, less the short Latin insertions; the rest keeps its words and times */
export function withoutRussianLatinNoise<T extends { text: string }>(lines: T[]): T[] {
  return lines.flatMap((line) => {
    const text = cleanRussianLatinNoise(line.text)
    return text ? [{ ...line, text }] : []
  })
}
