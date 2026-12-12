/** Personal glossary: names, products and acronyms the person wants spelled right in every meeting (Settings → Language) */

/** long enough for a product name with a word or two after it */
export const MAX_TERM = 50
/** whisper reads only a few of them; the notes get all, so the list stays a size the notes can carry */
export const MAX_TERMS = 100
/** a replacement's words, each no longer than a term */
export const MAX_WORDS = MAX_TERM
export const MAX_PAIRS = 100

const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_TERM).trim()

/** a spelled-out replacement: what is heard -> what to write */
export type GlossaryPair = { from: string; to: string }

/** the list with one more term, or the same list: blank, already there (whatever its case) or full */
export function addTerm(list: string[], term: string): string[] {
  const t = clean(term)
  if (!t || list.length >= MAX_TERMS || list.some((x) => x.toLowerCase() === t.toLowerCase())) return list
  return [...list, t]
}

/** what was saved or sent, made safe: strings only, each once, at most MAX_TERMS */
export function cleanJargon(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.reduce<string[]>((list, x) => (typeof x === 'string' ? addTerm(list, x) : list), [])
}

/** one replacement, or undefined when either side is blank or they are the same words */
export function glossaryPair(from: unknown, to: unknown): GlossaryPair | undefined {
  if (typeof from !== 'string' || typeof to !== 'string') return undefined
  const pair = { from: clean(from), to: to.replace(/\s+/g, ' ').trim().slice(0, MAX_WORDS).trim() }
  if (!pair.from || !pair.to || pair.from.toLowerCase() === pair.to.toLowerCase()) return undefined
  return pair
}

/** the list with one more replacement, or the same list: blank, the same heard word (whatever its case) or full */
export function addPair(list: GlossaryPair[], from: string, to: string): GlossaryPair[] {
  const pair = glossaryPair(from, to)
  if (!pair || list.length >= MAX_PAIRS || list.some((x) => x.from.toLowerCase() === pair.from.toLowerCase())) return list
  return [...list, pair]
}

/** what was saved or sent, made safe: pairs of strings only, each heard word once, at most MAX_PAIRS */
export function cleanGlossary(v: unknown): GlossaryPair[] {
  if (!Array.isArray(v)) return []
  return v.reduce<GlossaryPair[]>((list, x) => {
    if (!x || typeof x !== 'object') return list
    const { from, to } = x as { from?: unknown; to?: unknown }
    return typeof from !== 'string' || typeof to !== 'string' ? list : addPair(list, from, to)
  }, [])
}
