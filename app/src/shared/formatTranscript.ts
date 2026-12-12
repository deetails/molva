/**
 * A long stretch of speech (a monologue without a pause) reads as one wall of text. The view and every export cut it
 * at sentence boundaries into readable paragraphs, with a timecode at least every 45 seconds. The saved transcript is
 * not changed: the cutting is done while drawing and exporting.
 */

export type TimedPart = { text: string; startMs: number }

const words = (s: string) => s.split(/\s+/).filter(Boolean).length

/** a pause or a very long line is worth cutting; short turns are left exactly as they are */
export const isLong = (text: string, startMs: number, endMs: number, minWords = 100): boolean =>
  words(text) >= minWords || (endMs - startMs >= 90_000 && words(text) >= 40)

/** sentence-sized pieces, keeping their punctuation and the spaces between them */
function sentences(text: string): string[] {
  const out = text.match(/[^.!?…]+(?:[.!?…]+["»”’)]*)?\s*/gu) ?? []
  const clean = out.map((s) => s.trim()).filter(Boolean)
  return clean.length ? clean : [text]
}

/**
 * The line cut at sentence boundaries into parts of about 90 words or 45 seconds. Each part knows the moment it
 * starts (estimated by its share of the words); the first part starts when the line does.
 */
export function splitLong(text: string, startMs: number, endMs: number, o: { maxWords?: number; maxMs?: number; minWords?: number } = {}): TimedPart[] {
  if (!isLong(text, startMs, endMs, o.minWords)) return [{ text, startMs }]
  const maxWords = o.maxWords ?? 90, maxMs = o.maxMs ?? 45_000
  const total = words(text)
  const duration = Math.max(0, endMs - startMs)
  const maxByTime = total && duration ? Math.max(12, Math.round((total * maxMs) / duration)) : maxWords
  const limit = Math.min(maxWords, Math.max(12, maxByTime))
  const chunks: string[] = []
  let current = '', count = 0
  for (const sentence of sentences(text)) {
    const n = words(sentence)
    if (current && count + n > limit) { chunks.push(current.trim()); current = ''; count = 0 }
    current += `${current ? ' ' : ''}${sentence}`
    count += n
  }
  if (current.trim()) chunks.push(current.trim())
  // a run-on without a sentence break: cut it by words, so no part runs far past a minute
  if (chunks.length === 1 && words(chunks[0]) > limit * 1.5) {
    const all = chunks[0].split(/\s+/).filter(Boolean)
    chunks.length = 0
    for (let i = 0; i < all.length; i += limit) chunks.push(all.slice(i, i + limit).join(' '))
  }
  if (!chunks.length) return [{ text, startMs }]
  let seen = 0
  return chunks.map((chunk, i) => {
    const at = i === 0 ? startMs : total && duration ? startMs + Math.round((seen / total) * duration) : startMs
    seen += words(chunk)
    return { text: chunk, startMs: at }
  })
}
