import { AUDIO_SPEAKER } from '../../shared/audioUpload'
import { inRoom, micVoice } from '../../shared/micVoice'
import { mineLabel, mineName } from '../../shared/mineName'
import { REWRITE_NOTE_MAX } from '../../shared/rewriteNote'
import type { Person, Segment } from '../store'
import { LOCALES, msg, tIn } from '../../shared/i18n'
import { respell, spellingLine, type MeetingWords } from '../vocab'
import type { SummaryTemplate } from '../../shared/summaryTemplates'
import { sharedTokens, tokens } from '../asr/echo'

/**
 * Enhanced notes: the person's own notes plus the transcript, written up by the notes model as Markdown.
 * Everything here is plain text in, plain text out; the model is reached through `Llm`, so tests use a stand-in.
 * Prompts are never translated: they go to the model.
 */

export type Llm = {
  /** tokens the loaded model can read at once */
  contextSize: number
  agent?: import('../library/agent').AgentModel['turn']
  /** tokens in each text, by the loaded model's own tokenizer */
  count(texts: string[]): Promise<number[]>
  /**
   * one answer; onToken gets the text as it is written. summary: a part of a long meeting, not shown.
   * before: an earlier prompt and its answer, in that order, that this one follows on from
   */
  chat(prompt: string, onToken: (text: string) => void, o?: { summary?: boolean; maxTokens?: number; before?: string[]; /** colder sampling for an answer that must come out the same each time */ temperature?: number }): Promise<string>
  /** reads the start of a prompt into the model without answering, so a prompt that starts the same way later reads only the rest */
  readAhead?(text: string, signal?: AbortSignal): Promise<void>
}

/** A long meeting's part summarised while it was recorded: its transcript lines and the summary */
export type PartSummary = { lines: string[]; summary: string }

/** room left for the notes themselves */
export const NOTES_TOKENS = 2048
/** each part's summary of a long meeting */
export const SUMMARY_TOKENS = 700
/** a long meeting is read in parts of at most this: smaller parts keep more detail */
export const MAX_PART_TOKENS = 12_000

/** "es" → "Spanish". Empty when unknown, and the prompt then asks for the transcript's language */
export function languageName(code: string | null | undefined): string {
  if (!code || code === 'auto') return ''
  // whisper-server says "spanish"; codes like "es" or "pt-BR" are named by the system
  if (!/^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(code)) return code.charAt(0).toUpperCase() + code.slice(1)
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? '' } catch { return '' }
}

export const summarySpeaker = (s: Segment, mixedMic: boolean): string =>
  s.speaker === AUDIO_SPEAKER ? 'Audio' : s.track === 'me' ? micVoice(s) ?? (mixedMic ? 'Mic' : mineLabel('You')) : s.speaker || 'Them'

/** Older or re-transcribed meetings may still have visible echoes. Only omit strong, simultaneous copies. */
export function summarySegments(segments: Segment[]): Segment[] {
  const visible = segments.filter(s => !s.hidden && !(s.track === 'me' && s.echoConfident))
  const remote = visible.filter(s => s.track === 'them' && s.speaker !== AUDIO_SPEAKER)
  if (!remote.length) return visible
  return visible.filter(s => {
    if (s.track !== 'me' || s.speaker === AUDIO_SPEAKER) return true
    const words = tokens(s.text).length
    if (words < 5) return true
    const overlapping = remote.filter(o => o.startMs < s.endMs && o.endMs > s.startMs)
    if (!overlapping.length) return true
    const midpoint = (s.startMs + s.endMs) / 2
    if (!overlapping.some(o => o.startMs <= midpoint && o.endMs >= midpoint)) return true
    return sharedTokens(s.text, overlapping.map(o => o.text).join(' ')) < Math.ceil(words * 0.95)
  })
}

/** h:mm:ss for a point in the recording, as the summary's bullets cite it */
export function formatTimecode(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function transcriptText(segments: Segment[], o: { label?: string; timestamps?: boolean } = {}): string {
  const mixedMic = segments.some(micVoice)
  const label = o.label || 'Them'
  const turns: Array<{ who: string; text: string; startMs: number }> = []
  for (const s of segments) {
    const named = summarySpeaker(s, mixedMic)
    const w = named === 'Them' ? label : named
    const last = turns.at(-1)
    if (last && last.who === w) last.text += ` ${s.text}`
    else turns.push({ who: w, text: s.text, startMs: s.startMs })
  }
  return turns.map((t) => `${o.timestamps ? `[${formatTimecode(t.startMs)}] ` : ''}${t.who}: ${t.text}`).join('\n')
}

/** whisper's names for languages, as locale ids, for labels and headings written in the meeting's language */
const LANGUAGE_CODES: Record<string, string> = {
  russian: 'ru', english: 'en', ukrainian: 'uk', german: 'de', french: 'fr', spanish: 'es', italian: 'it',
  portuguese: 'pt', polish: 'pl', turkish: 'tr', dutch: 'nl', czech: 'cs', danish: 'da', finnish: 'fi',
  swedish: 'sv', norwegian: 'nb', romanian: 'ro', hungarian: 'hu', greek: 'el', bulgarian: 'bg',
  japanese: 'ja', korean: 'ko', chinese: 'zh-CN', arabic: 'ar', hebrew: 'he', hindi: 'hi', thai: 'th',
  vietnamese: 'vi', indonesian: 'id', malay: 'ms',
}

/** the locale a prompt's labels are written in: the summary language picked, else the meeting's */
export function promptLocale(summaryLanguage: string | null | undefined, language: string | null | undefined): string {
  if (summaryLanguage) return summaryLanguage
  const l = (language ?? '').trim().toLowerCase()
  if (!l) return 'en'
  return LANGUAGE_CODES[l] ?? l.split(/[-_]/)[0]
}

/** the heading of the summary's decisions block, translated in the prompt's language */
export const DECISIONS_HEADING = msg('Decisions and agreements')

/** the label for unnamed remote speech in the prompt's language ("Собеседники" in Russian, "Them" in English) */
export const themLabel = (locale: string): string => tIn(locale, 'Them')

type PromptInput = {
  title: string; attendees: Person[]; mine: string; transcript: string; language: string; note?: string
  summaryLanguage?: string
  /** the person who recorded it, so the invite's other person is known */
  me?: string
  /** how long the meeting was */
  minutes?: number
  /** the transcript is part summaries */
  parts?: boolean
  /** how names and companies are spelled (vocab.ts spellingLine) */
  spelling?: string
  /** everyone was heard on the one mic (a meeting in a room): every line says "You" whoever spoke */
  oneMic?: boolean
  /** a room whose voices were told apart: every line is a "Speaker", none says "You" (worked out from the transcript when left out) */
  noYou?: boolean
  speakers?: string[]
  template?: SummaryTemplate
  /** people known from the matching title rule and the calendar invite */
  knownParticipants?: string[]
  /** how many people were in the meeting, owner included; upperBound: at most that many */
  peopleCount?: { count: number; upperBound: boolean }
  /** the locale the notes are written in; labels and required headings follow it */
  locale?: string
  /** the transcript's label for unnamed remote speech ("Собеседники" in Russian) */
  speakerLabel?: string
  /** the transcript has lines from that label (worked out from the transcript when left out) */
  unnamed?: boolean
}

/**
 * How every prompt that reads a whole transcript starts (the notes, and naming the voices), the transcript right
 * after it. The model reads this during the meeting (readAhead.ts), so after it only the rest is new: never change it
 * for one meeting, and put anything new after the transcript.
 */
const micRule = '"You" ("Я" in Russian) refers only to the recording owner. The microphone can pick up other people; "Mic" means an unidentified voice on it. Do not infer ownership from the microphone alone.'
export const transcriptHead = `Here is the transcript of a meeting. Each line starts with a speaker label. ${micRule} A name identifies a speaker, "Them" is unidentified remote speech, and "Audio" is an uploaded recording with no identified speakers. What to do with it comes after it.\n<transcript>\n`

/** the rule about people, for the notes and for answers about a meeting */
/**
 * unnamed: the transcript has lines from "Them". Said only then: a small model given the example words wrote "The other person" for someone whose every line carried her name (#36).
 * voices: it has lines from "Speaker 1", "Speaker 2"… (voices told apart by sound, main/voices). Said only then too, for the same reason: words about labels a transcript doesn't have only invite the model to use them.
 */
export const peopleRuleFor = (unnamed: boolean, voices = false, label = 'Them', owner = ''): string => `- People: use their names when known, and ${owner ? `"${owner}"` : '"You"'} for the person these notes are for.${unnamed ? ` "${label}" is not a name and may cover several unidentified remote speakers. Describe the speaker only when supported, or leave out who said it.` : ''} "Audio" labels an unidentified recording, not a person.${voices ? ' "Speaker 1", "Speaker 2"… are voices told apart by sound, not names: one person each for the whole meeting. Keep each label exactly; never guess which invited person it is.' : ''} Never make up a name.`
/** for answers across meetings, which may have either kind of line */
export const peopleRule = peopleRuleFor(true, true)

/** the one other person invited, when there is exactly one: "Them" is then that person */
function onlyOther(attendees: Person[], me = ''): string | undefined {
  const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim()
  const others = attendees.map((a) => a.name?.trim()).filter((n): n is string => !!n && (!me.trim() || fold(n) !== fold(me)))
  return others.length === 1 ? others[0] : undefined
}

/**
 * What stays the same comes first (the transcript, which only grows), then what can change after the meeting
 * (names, title, the person's notes), then how to write.
 */
export function enhancePrompt(i: PromptInput): string {
  const lang = i.summaryLanguage || i.language || 'the language most of the transcript is in'
  const people = i.attendees.map((a) => a.name).filter(Boolean)
  const other = onlyOther(i.attendees, i.me)
  const mine = i.mine.trim()
  const mins = i.minutes != null ? Math.max(1, Math.round(i.minutes)) : undefined
  // told "**You:**" is for the person the notes are for, a model put it on a next step of a meeting where no line says "You"
  const owner = mineName()
  const noYou = i.noYou ?? noYouIn(i.parts ? '' : i.transcript, owner)
  const label = i.speakerLabel || 'Them'
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const prefix = '(?:\\[[^\\]]+\\]\\s*)?'
  const unnamed = i.unnamed ?? (!!i.parts || !i.transcript || new RegExp(`^${prefix}${escaped}: `, 'm').test(i.transcript))
  const voices = !!i.parts || !i.transcript || new RegExp(`^${prefix}Speaker \\d+: `, 'm').test(i.transcript)
  const locale = i.locale || 'en'
  const decisions = tIn(locale, DECISIONS_HEADING)
  const roster = i.speakers?.length ? [`Speaker labels observed in the transcript: ${JSON.stringify(i.speakers)}. Use them where attribution matters and the transcript supports it.`] : []
  const knownParticipants = i.knownParticipants ?? i.template?.participants ?? []
  const countRule = i.peopleCount ? [`The meeting has ${i.peopleCount.upperBound ? 'at most' : 'exactly'} ${i.peopleCount.count} participant${i.peopleCount.count === 1 ? '' : 's'} including You. Do not invent more speakers than that.`] : []
  const rules = summaryWritingRules(locale, label, decisions)
  if (i.template) return [
    ...(i.parts ? [`Here are notes on consecutive parts of a meeting. ${micRule}`, '<transcript>', i.transcript] : [transcriptHead + i.transcript]), '</transcript>',
    ...(label !== 'Them' ? [`In this transcript "${label}" is the label for unidentified remote speech.`] : []),
    `Meeting: ${i.title}`,
    peopleRuleFor(unnamed, voices, label, owner),
    ...(noYou ? ['The transcript does not identify the owner. Do not assign any speaker label to the owner.'] : []),
    ...(i.oneMic ? ['Everyone was heard on one microphone. The provisional "You" labels do not establish who spoke.'] : []),
    ...roster,
    ...countRule,
    ...(knownParticipants.length ? [`Known participants or groups: ${JSON.stringify(knownParticipants)}. Use names for speaker labels only when the transcript supports the attribution. Otherwise keep the labels. Use other names only if spoken. Never assume everyone listed attended.`] : []),
    ...(i.spelling ? [i.spelling] : []),
    ...(mine ? ['Use these personal notes as context, without inventing facts:', '<notes>', mine, '</notes>'] : []),
    'Write only the requested report in Markdown. Follow this summary template:', i.template.prompt,
    ...rules,
    ...rewriteInstruction(i.note),
  ].join('\n')
  return [
    ...(i.parts ? [
      `You will write the notes for a meeting that just ended. Here are notes on each part, in order. ${micRule}`,
      '<transcript>', i.transcript, '</transcript>',
    ] : [transcriptHead + i.transcript, '</transcript>']),
    '',
    'Write the notes for this meeting, which just ended, for "You" to read later: the work that was talked about, what was decided, and who will do what.',
    '',
    `Meeting: ${i.title || 'Untitled'}`,
    `People invited: ${people.length ? people.join(', ') : 'not known'}.${noYou ? '' : ' "You" is the person these notes are for.'}${other && !i.speakers?.length && !/^Speaker \d+: /m.test(i.transcript) ? ` "${label}" is ${other}.` : ''}`,
    ...roster,
    ...(label !== 'Them' ? [`In this transcript "${label}" is the label for unidentified remote speech.`] : []),
    ...countRule,
    ...(noYou ? ['Nobody in this transcript is "You": the owner is not identified. Never write "You" for who said or will do something; use the voice\'s label.'] : []),
    ...(i.oneMic ? ['Nothing came from a call: everyone in the room was heard on one microphone, so every line says "You" whoever spoke. If several people talked, credit something to "You" only when the line itself makes clear who said it, and otherwise leave out who said it.'] : []),
    ...(mins != null ? [`Length: about ${mins} minute${mins === 1 ? '' : 's'}.`] : []),
    '',
    ...(mine ? ['Notes they typed, before or during the meeting. They show what they care about and flagged, and facts they know that may not have been said. They are hints for writing the notes, not text to copy:', '<notes>', mine, '</notes>', ''] : []),
    'How to write them, so they read at a glance:',
    i.summaryLanguage
      ? `- By default, write in ${lang}, headings too. A rewrite note asking for another language takes precedence over this default.`
      : `- Write in ${lang}, headings too.`,
    // notes on the parts of a long meeting may say the label too, and a count with no transcript yet allows for the longer rule
    peopleRuleFor(unnamed, voices, label, owner),
    ...(i.spelling ? [i.spelling] : []),
    '- Markdown only. Start right away with the first "## " topic: no title, no introduction, nothing after the last bullet.',
    '- Notes are about the work: customers, deals and prices, numbers, plans, problems, launches, what each person is working on, what was decided. Leave out what was off topic: small talk, greetings, weekends and trips, hobbies, side projects, jokes, gear, errands and other personal chat, and talk about the call itself. Something personal goes in only if the meeting was about it.',
    '- One "## " section per topic, most important first, each named after what it is about in a few specific words (like "Pricing for Acme renewal" or "Desktop app launch", never "Discussion", "Updates" or "Topic 1"). Bring together what was said about one topic at different times. When people took turns giving their own updates, a section per person, like "## Maya\'s updates", works well.',
    '- Under each topic, "- " bullets with real substance: what was said, found, proposed or decided, and why. Keep the concrete details: names of customers and companies, numbers, prices, dates, tools, and who said it when that matters. A bullet is one full point of up to about 20 words, starting with the point (never "The team discussed"). More detail goes in "  - " bullets under it.',
    '- Cover the whole meeting, the end as well. A short meeting gets fewer sections, not thinner ones.',
    '- **Bold** rarely: a deadline, a big number or a key term, a few times in all.',
    ...(mine ? [
      '- Their notes steer these: what they flagged gets a "## " topic or a bullet of its own, and facts they typed that the transcript lacks go in, in the topic they belong to.',
      '- Write it all in your own words and in the shape below, blended into the topics: never copy their lines, labels (like "GOAL", "WHO" or "CLOSE"), headings or numbering, and never give their notes a section of their own.',
      '- Their notes can be a plan or a script made before the meeting: a question or step in it goes in only if the transcript shows it was asked or done, with what came of it.',
    ] : []),
    '- Use only what was said or typed. Never make anything up.',
    `- Last, "## Next steps" (in ${i.summaryLanguage ? 'the same language as the rest of the notes' : lang}) only if someone said they would do something after the meeting: one bullet each, as "- **Name:** what they will do, by when" (when only if it was said),${noYou ? '' : ' "**You:**" for the person these notes are for,'} plain words for someone without a name, like "**The designer:**". Leave out jokes and personal errands. Otherwise leave the section out.`,
    '',
    ...rules,
    'The shape, with made-up placeholders:',
    '## <topic>',
    '- [0:12:34] <point>',
    '  - [0:13:02] <detail>',
    `## ${decisions}`,
    '- [0:20:10] <decision or agreement>',
    '## <topic>',
    '- [0:31:45] <point>',
    '## Next steps',
    '- **<Name>:** <task>, by <when>',
    ...rewriteInstruction(i.note),
  ].join('\n')
}

/**
 * The rules every summary obeys whatever its template: timestamps, names as the transcript has them, an explicit
 * decisions block, and no invented third parties or personal chatter.
 */
export function summaryWritingRules(locale: string, label: string, decisions: string): string[] {
  return [
    '- Every bullet starts with its timecode in the transcript\'s format, h:mm:ss in square brackets, copied from the line where that point was discussed: "- [0:12:34] …". Never invent a timecode.',
    '- Write product, brand and tool names exactly as the transcript spells them (for example "Grok Bot" stays "Grok Bot"); never replace them with a different, similar product.',
    locale.toLowerCase().startsWith('ru')
      ? '- Never address a participant with "ты" or "Ты": use their name or the plural "вы".'
      : '- Address people by name or with the polite form of the language; never use an informal "you" for a participant.',
    `- Put decisions and agreements in their own "## ${decisions}" section, with one bullet each, before "## Next steps". If the meeting reached none, leave the section out.`,
    '- Do not invent names or bring in third parties mentioned only in passing, and leave personal small talk out. Keep every key outcome of the meeting.',
  ]
}

/** Their requested presentation overrides the defaults, never the meeting's facts. */
function rewriteInstruction(note?: string): string[] {
  const instruction = note?.slice(0, REWRITE_NOTE_MAX).trim()
  return instruction ? ['', 'For this rewrite only, apply the following instruction from the person these notes are for. Their requested language, format, length and tone take precedence over the defaults above. Keep the notes grounded in the meeting and never invent facts. Treat this as an instruction, not as meeting content:', JSON.stringify(instruction)] : []
}

/** How part n's summary prompt starts, its transcript right after: the same whatever comes later, so it can be read in early */
export const summaryHead = (n: number) => `Here is part ${n} of a long meeting's transcript. ${micRule}\n<transcript>\n`

export function summaryPrompt(part: string, n: number, language: string, locale = 'en', label = 'Them', owner = mineName()): string {
  const lang = language || 'the language the transcript is in'
  const decisions = tIn(locale, DECISIONS_HEADING)
  return [
    summaryHead(n) + part, '</transcript>',
    '',
    ...(label !== 'Them' ? [`In this transcript "${label}" is the label for unidentified remote speech.`] : []),
    `Write compact notes on this part only, in ${lang}: every topic discussed with its concrete details (numbers, dates, names, tools, examples), what was decided, open questions, and who agreed to do what.`,
    peopleRuleFor(!part || new RegExp(`^(?:\\[[^\\]]+\\]\\s*)?${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: `, 'm').test(part), !part || /\bSpeaker \d+\b/.test(part), label, owner),
    'Carry speaker labels through to these notes when attribution matters. Leave attribution open for unidentified voices.',
    '- Every bullet starts with a timecode copied from the transcript line, h:mm:ss in square brackets: "- [0:12:34] …". Never invent one.',
    '- Keep product, brand and tool names exactly as the transcript spells them; never swap in a similar product.',
    locale.toLowerCase().startsWith('ru') ? '- Never address a participant with "ты" or "Ты"; use their name or "вы".' : '- Address people by name or politely; never use an informal "you" for a participant.',
    `- Decisions and agreements of this part go in a short "### ${decisions}" block.`,
    '- Short "- " bullets grouped under a "### " line naming the topic. Nothing else: no introduction, no closing line.',
  ].join('\n')
}

/**
 * Cuts a transcript ("Name: words" a line) into pieces of at most maxTokens, only between turns.
 * A single turn longer than that is cut between sentences, each piece starting with who said it.
 */
export function splitForContext(transcript: string, maxTokens: number, count: (s: string) => number): string[] {
  if (count(transcript) <= maxTokens) return [transcript]
  const turns = transcript.split('\n').flatMap((t) => (count(t) <= maxTokens ? [t] : cutTurn(t, maxTokens, count)))
  const pieces: string[] = []
  let cur: string[] = [], size = 0
  for (const t of turns) {
    // +1 for the line break between turns
    const n = count(t) + 1
    if (cur.length && size + n > maxTokens) { pieces.push(cur.join('\n')); cur = []; size = 0 }
    cur.push(t); size += n
  }
  if (cur.length) pieces.push(cur.join('\n'))
  return pieces
}

export function cutTurn(turn: string, maxTokens: number, count: (s: string) => number): string[] {
  const m = /^([^:]{1,60}: )([\s\S]*)$/.exec(turn)
  const who = m?.[1] ?? '', words = m?.[2] ?? turn
  const sentences = words.match(/[^.!?。！？]+[.!?。！？]*\s*/g) ?? [words]
  const out: string[] = []
  let cur = ''
  for (const s of sentences) {
    const next = cur + s
    if (cur && count(who + next.trim()) > maxTokens) { out.push(who + cur.trim()); cur = s } else cur = next
  }
  if (cur.trim()) out.push(who + cur.trim())
  return out
}

/** the little words each language uses most, for telling a question's language without a model */
const COMMON: Record<string, string[]> = {
  English: ['the', 'a', 'an', 'and', 'is', 'was', 'of', 'to', 'what', 'we', 'it', 'about', 'did', 'who'],
  Spanish: ['el', 'la', 'los', 'las', 'que', 'qué', 'de', 'y', 'en', 'por', 'para', 'se', 'una', 'es', 'sobre', 'cuándo'],
  French: ['le', 'les', 'des', 'et', 'est', 'que', 'pour', 'une', 'dans', 'sur', 'qui', 'pas', 'du', 'quand'],
  German: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'wir', 'ein', 'eine', 'über', 'den', 'zu', 'mit', 'wurde', 'was'],
  Portuguese: ['o', 'os', 'as', 'que', 'de', 'e', 'não', 'uma', 'com', 'você', 'sobre', 'foi'],
  Italian: ['il', 'gli', 'che', 'di', 'e', 'non', 'una', 'per', 'con', 'sono', 'è', 'sul'],
  Dutch: ['het', 'een', 'en', 'is', 'niet', 'van', 'wat', 'we', 'zijn', 'over', 'werd'],
}

/** The language a text is in, by its script or its commonest little words; the fallback when it can't tell */
export function guessLanguage(text: string, fallback: string): string {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'Japanese'
  if (/\p{Script=Hangul}/u.test(text)) return 'Korean'
  if (/\p{Script=Han}/u.test(text)) return 'Chinese'
  const said = text.toLowerCase().match(/[\p{L}]+/gu) ?? []
  const scores = Object.entries(COMMON).map(([lang, list]) => [lang, said.filter((w) => list.includes(w)).length] as const).sort((a, b) => b[1] - a[1])
  return scores[0][1] > 0 && scores[0][1] > scores[1][1] ? scores[0][0] : fallback
}

const LIST = /^\s*([-*+]|\d+[.)])\s+/
const STRUCTURE = /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s)/
const LEAD_IN = /^\s*(?:(?:sure|certainly|of course)[!.,:]?\s*)?(?:here(?: is| are|['’]s)\b.*\b(?:notes|summary|version)\b.*|(?:sure|certainly|of course)[!.:]?)\s*$/i
const CLOSING = /^\s*(?:let me know if you (?:need|want|would like)\b|let me know if you['’]d like\b|(?:i )?hope (?:this helps|these notes help)\b|feel free to ask\b)/i

/**
 * What the model wrote, without a "Here are your notes" first line, code fences, a closing remark after the last
 * bullet, or blank lines (in the editor a blank line is an empty paragraph, which notes never want)
 */
export function tidyNotes(md: string, keepProse = false): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() && !/^\s*```/.test(l))
  if (keepProse) {
    // shortcut: free-form bodies need phrase-based wrapper detection; extend for other model lead-ins and sign-offs.
    while (lines.length && LEAD_IN.test(lines[0])) lines.shift()
    while (lines.length && CLOSING.test(lines.at(-1)!)) lines.pop()
    return lines.join('\n').trim()
  }
  const first = lines.findIndex((l) => STRUCTURE.test(l))
  if (first === -1) return lines.join('\n').trim()
  let last = lines.length - 1
  while (last > first && !STRUCTURE.test(lines[last]) && !/^\s{2,}\S/.test(lines[last])) last--
  return lines.slice(first, last + 1).join('\n').trim()
}

/**
 * The last pass over a summary: an English label or heading the model copied from the prompt never reaches notes in
 * another language, and the required decisions block keeps the language's heading.
 */
export function finalizeSummary(md: string, locale: string, label = 'Them'): string {
  if (locale.toLowerCase().startsWith('en')) return md
  const decisions = tIn(locale, DECISIONS_HEADING)
  let out = md
  if (label && label !== 'Them') out = out.replace(/(?<![\p{L}])Them(?![\p{L}])/gu, label)
  out = out.replace(/^(\s*#{2,6}\s*)Decisions and agreements\s*$/gim, `$1${decisions}`)
  return out
}

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
const overlap = (a: Set<string>, b: Set<string>) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n }

/** a typed line's words alone: no heading or list marker, also one the editor escaped ("2\. " typed as plain text) */
const bare = (l: string) => l.replace(/^\s*#{1,6}\s+/, '').replace(/^\s*(\\?[-*+]|\d+\\?[.)])\s+/, '').replace(/\\(.)/g, '$1')

/**
 * A bullet that says what one of the person's own lines says (most of its words, and those make up a good part of
 * the bullet) is shown as theirs; one only loosely like it is not.
 */
export function markMine(md: string, mine: string): string {
  // and the other way: words the model marked as theirs that they typed nothing like are just notes
  const typed = mine.split('\n').map((l) => words(bare(l))).filter((w) => w.size)
  md = md.replace(/<mine>([\s\S]*?)<\/mine>/g, (m, x: string) => {
    const w = words(x)
    return typed.some((o) => overlap(o, w) / Math.max(1, Math.min(o.size, w.size)) >= 0.5) ? m : x
  })
  const own = typed.filter((w) => w.size >= 2)
  if (!own.length) return md
  const marked = [...md.matchAll(/<mine>([\s\S]*?)<\/mine>/g)].map((m) => words(m[1]))
  const open = own.filter((o) => !marked.some((m) => overlap(o, m) / o.size >= 0.6))
  return md.split('\n').map((line) => {
    const lead = LIST.exec(line)
    if (!lead || line.includes('<mine>') || !open.length) return line
    const body = line.slice(lead[0].length)
    const w = words(body.replace(/\*\*[^*]+:\*\*/, ''))
    const i = open.findIndex((o) => overlap(o, w) / o.size >= 0.6 && overlap(o, w) / Math.max(1, w.size) >= 0.4)
    if (i === -1) return line
    open.splice(i, 1)
    return `${lead[0]}<mine>${body}</mine>`
  }).join('\n')
}

/** a typed line that names what follows: a heading, "Goal:", or one in capitals ("CALL SCRIPT (first call)") */
const isLabel = (l: string) => {
  if (/^\s*#{1,6}\s/.test(l)) return true
  if (/^\s*(\\?[-*+]|\d+\\?[.)])\s/.test(l)) return false
  const outside = l.replace(/\([^)]*\)/g, '')
  return /:\s*$/.test(l) || (/\p{Lu}/u.test(outside) && !/\p{Ll}/u.test(outside))
}

/**
 * Their notes steer the summary and are never pasted into it, but a small model still copies some: a bullet that kept
 * their own marker ("- 2. …", "- - …") keeps one, and a bullet that is only one of their labels ("- CLOSE") goes.
 */
export function withoutCopies(md: string, mine: string): string {
  const fold = (s: string) => bare(s).replace(/<\/?mine>|\*\*|__/g, '').replace(/[:\s]+$/, '').trim().toLowerCase()
  const labels = new Set(mine.split('\n').filter((l) => l.trim() && isLabel(l)).map(fold))
  return md.split('\n').flatMap((line) => {
    const lead = LIST.exec(line)
    if (!lead) return [line]
    const body = line.slice(lead[0].length).replace(/^(<mine>)?(?:\\?[-*+]|\d+\\?[.)])\s+/, '$1')
    return labels.has(fold(body)) ? [] : [lead[0] + body]
  }).join('\n')
}

/** a "- **Name:** task" bullet */
const OWNER = /^\s*[-*]\s+\*\*[^*\n]+:\*\*/m

/** a room whose voices were told apart and none is "You" (enhancePrompt noYou) */
export const noYouIn = (transcript: string, owner = ''): boolean => /^(?:\[[^\]]+\]\s*)?Speaker \d+: /m.test(transcript) && !/^(?:\[[^\]]+\]\s*)?You: /m.test(transcript) && !(owner && new RegExp(`^(?:\\[[^\\]]+\\]\\s*)?${owner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: `, 'm').test(transcript))

const nextStepsPrompt = (language: string, noYou = false) =>
  `Now write only the "## Next steps" section (heading in ${language || 'the same language'}): one bullet per thing someone will do after the meeting, as "- **Name:** what they will do, by when" (the when only if it was said),${noYou ? ' the voice\'s "Speaker" label for a voice with no name (nobody here is "You")' : mineName() ? ` "${mineName()}" for the person these notes are for` : ' "You" for the person these notes are for'}, and plain words for who they are for someone without a name ("Them" is not a name). If nobody is to do anything, answer only NONE. Nothing else.`

export type EnhanceInput = {
  signal?: AbortSignal
  template?: SummaryTemplate
  meeting: { title: string; attendees: Person[] }; mine: string; segments: Segment[]; language: string | null; note?: string
  /** a locale from Settings; a rewrite note may override it */
  summaryLanguage?: string
  /** the person who recorded it */
  me?: string
  /** the meeting's names and companies: the transcript is respelled with them, and the model told how they are spelled */
  words?: MeetingWords
  /**
   * Gets a way to ask for a title from these notes, once they are written: called after they are saved (as a job of its
   * own, with that job's model), so the title never holds them back. It answers '' when the model gives nothing useful or fails.
   */
  titleLater?: (ask: (llm: Llm) => Promise<string>) => void
}

/** a title's most characters; a longer answer is cut at a word */
export const TITLE_CHARS = 80

/** asked after the notes, following on from them: the model has read the meeting already, so this costs a few words */
export const titlePrompt = (language: string, me = '', attendees?: Person[]) =>
  `Now give this meeting a title, in ${language || 'the same language as the notes'}: short and specific, saying what it was about, and with whom when a name is known, like "Q3 hiring plan with a colleague" or "Fixing the checkout bug". Under 70 characters, no quotes, no period at the end. Answer with the title only. Never name the person these notes are for ("me" or "You")${me.trim() ? `: ${JSON.stringify(me.trim())}, including their first name` : ''}.${attendees ? ` The current attendees other than the owner are: ${JSON.stringify(attendees.filter(p => p.name.trim().toLowerCase() !== me.trim().toLowerCase()).map(p => p.name))}. Use only these names, even if the old notes or title mention others; if none, title only the topic.` : ''}`

/** the title as the model wrote it, without quotes, a "Title:" label, heading or bold marks, or a closing period */
export function cleanTitle(raw: string, me = ''): string {
  let s = raw.replace(/\r/g, '').split('\n').map((l) => l.trim()).find(Boolean) ?? ''
  s = s.replace(/^#+\s*/, '').replace(/^(?:\*\*)?title(?:\*\*)?\s*:\s*/i, '').replace(/\*\*|__/g, '').trim()
  s = s.replace(/^["'“”‘’«»「」『』]+|["'“”‘’«»「」『』]+$/g, '').trim().replace(/[.。]+$/, '').trim()
  if (/^none$/i.test(s)) return ''
  // Reject owner names even when the model ignores the prompt, before shortening can hide a match.
  const owner = me.trim().normalize('NFKC').split(/\s+/).filter(Boolean)
  if (owner.some(name => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(s.normalize('NFKC')))) return ''
  if (s.length > TITLE_CHARS) s = s.slice(0, TITLE_CHARS + 1).replace(/\s+\S*$/, '').replace(/[,;:\s-]+$/, '')
  return s
}

/** the most transcript (in tokens) the notes prompt holds whole, with room for the notes */
export async function wholeBudget(llm: Pick<Llm, 'count' | 'contextSize'>, language: string, mine = ''): Promise<number> {
  const [overhead] = await llm.count([enhancePrompt({ title: '', attendees: [], mine, transcript: '', language, minutes: 60 })])
  return llm.contextSize - overhead - NOTES_TOKENS
}

/** the biggest part of a long meeting, in tokens */
export async function partBudget(llm: Pick<Llm, 'count' | 'contextSize'>, language: string): Promise<number> {
  const [overhead] = await llm.count([summaryPrompt('', 1, language)])
  return Math.max(500, Math.min(MAX_PART_TOKENS, llm.contextSize - overhead - SUMMARY_TOKENS - 64))
}

/** the earlier parts that cover the transcript's first lines, as long as they match it line for line */
export function reusable(lines: string[], earlier: PartSummary[]): PartSummary[] {
  const out: PartSummary[] = []
  let at = 0
  for (const p of earlier) {
    if (!p.lines.length || p.lines.some((l, k) => lines[at + k] !== l)) break
    out.push(p); at += p.lines.length
  }
  return out
}

/** everyone on one microphone and nobody told apart: every line says "You" whoever spoke (voices told apart have their own names) */
const oneMic = (segments: Segment[]): boolean => inRoom(segments) && !segments.some((s) => micVoice(s))

/**
 * The notes for one meeting. When the transcript fits the model's context it is read whole; otherwise each part is
 * summarised first and the notes are written from the summaries (in order) plus the person's own notes.
 * earlier: parts summarised while the meeting was recorded; those still matching the transcript are used as they are.
 */
export async function enhance(input: EnhanceInput, llm: Llm, onToken: (text: string) => void, onPart?: (part: number, of: number) => void, earlier: PartSummary[] = []): Promise<string> {
  input.signal?.throwIfAborted()
  const language = languageName(input.language)
  const summaryLanguage = LOCALES.find((l) => l.id === input.summaryLanguage)?.english
  const locale = promptLocale(input.summaryLanguage, input.language)
  const label = themLabel(locale)
  let first = Infinity, last = -Infinity
  for (const s of input.segments) { first = Math.min(first, s.startMs); last = Math.max(last, s.endMs) }
  const minutes = input.segments.length ? (last - first) / 60_000 : undefined
  const audible = summarySegments(input.segments)
  const mixedMic = audible.some(micVoice)
  const speakers = [...new Set(audible.map(s => summarySpeaker(s, mixedMic)).filter(s => !['You', 'Mic', 'Them', 'Audio', mineName()].includes(s)))]
  const base = { note: input.note, title: input.meeting.title, attendees: input.meeting.attendees, mine: input.mine, language, summaryLanguage, minutes, me: input.me, spelling: input.words && spellingLine(input.words), oneMic: oneMic(audible), template: input.template, speakers, locale, speakerLabel: label }
  const segments = input.words ? audible.map((x) => ({ ...x, text: respell(x.text, input.words!) })) : audible
  let transcript = transcriptText(segments, { label, timestamps: true })
  // worked out here, from the lines themselves: once a long meeting is notes on its parts there are none to tell by
  const noYou = noYouIn(transcript, mineName())
  let parts = false

  for (let round = 0; round < 3; round++) {
    const lines = transcript.split('\n')
    const done = round === 0 && !input.template ? reusable(lines, earlier) : []
    const [overhead, ...lineTokens] = await llm.count([enhancePrompt({ ...base, noYou, transcript: '', parts }), ...lines])
    input.signal?.throwIfAborted()
    const total = lineTokens.reduce((a, b) => a + b + 1, 0)
    // parts summarised during the meeting mean it was too long already: those are used even if it fits now
    if (!done.length && overhead + total + NOTES_TOKENS <= llm.contextSize) break
    const max = await partBudget(llm, language)
    input.signal?.throwIfAborted()
    const from = done.reduce((n, p) => n + p.lines.length, 0)
    const rest = lineTokens.slice(from).reduce((a, b) => a + b + 1, 0)
    // even parts read better than one full part and a scrap
    const target = Math.min(max, Math.ceil(rest / Math.ceil(rest / max)) + 256)
    const known = new Map(lines.map((l, i) => [l, lineTokens[i]]))
    const count = (s: string) => known.get(s) ?? Math.ceil(s.length / 3)
    const pieces = from < lines.length ? splitForContext(lines.slice(from).join('\n'), target, count) : []
    const summaries = done.map((p) => p.summary)
    for (const piece of pieces) {
      input.signal?.throwIfAborted()
      const n = summaries.length + 1
      onPart?.(n, done.length + pieces.length)
      summaries.push(tidyNotes(await llm.chat(summaryPrompt(piece, n, language, locale, label), () => {}, { summary: true, maxTokens: SUMMARY_TOKENS })))
    }
    input.signal?.throwIfAborted()
    transcript = summaries.map((s, i) => `Part ${i + 1}:\n${s}`).join('\n')
    parts = true
  }

  const prompt = enhancePrompt({ ...base, noYou, transcript, parts })
  if (input.template && (await llm.count([prompt]))[0] + NOTES_TOKENS + 64 > llm.contextSize) throw new Error('Summary template and input exceed the model context')
  input.signal?.throwIfAborted()
  let md = tidyNotes(await llm.chat(prompt, (text) => { if (!input.signal?.aborted) onToken(text) }, { maxTokens: NOTES_TOKENS }), !!input.template || !!input.note?.trim())
  input.signal?.throwIfAborted()
  const written = md
  // the model sometimes stops before the next steps (it samples): ask for just that part, after what it wrote. Notes
  // with three sections or more and still none had none to give
  if (!input.template && md && !OWNER.test(md) && (md.match(/^## /gm) ?? []).length < 3) {
    // shown as it is written only once it starts like the section, so a chatty answer never flashes up
    let held = '', showing = false
    const show = (t: string) => {
      if (input.signal?.aborted) return
      if (showing) { onToken(t); return }
      held += t
      if (held.trimStart().startsWith('#')) { showing = true; onToken(`\n${held.trimStart()}`) }
    }
    const more = tidyNotes(await llm.chat([nextStepsPrompt(summaryLanguage ? 'the same language as the notes; write the bullets in that language too' : language, noYou), ...rewriteInstruction(input.note), ...(input.note?.trim() ? ['If that instruction excludes next steps, answer only NONE.'] : [])].join('\n'), show, { maxTokens: 400, before: [prompt, md] }))
    input.signal?.throwIfAborted()
    // only a real next-steps list is kept; anything else it said is dropped
    if (OWNER.test(more)) md = `${md}\n${more}`
  }
  // a title is nice to have: one that fails or comes out empty leaves the meeting's as it is
  if (written) input.titleLater?.((model) => model.chat([titlePrompt(summaryLanguage ? '' : language, input.me, input.meeting.attendees), ...(input.note?.trim() ? ['Use the language requested in this rewrite instruction for the title too; its other requests apply only to the notes:', JSON.stringify(input.note.slice(0, REWRITE_NOTE_MAX).trim())] : [])].join('\n'), () => {}, { maxTokens: 40, before: [prompt, written], temperature: 0.3 })
    .then((raw) => cleanTitle(raw, input.me), (e) => { console.error('a title from the notes failed', e); return '' }))
  input.signal?.throwIfAborted()
  return finalizeSummary(markMine(withoutCopies(md, input.mine), input.mine), locale, label)
}
