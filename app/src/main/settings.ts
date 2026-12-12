import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { betaOn } from '../shared/beta'
import { DEFAULT_GIGAAM_MODEL, GIGAAM_MODELS as GIGAAM_MODEL_IDS, gigaamModelSizeMb } from './asr/gigaamModel'
import { isLocale } from '../shared/i18n'
import { spokenOf, type Spoken } from '../shared/spoken'
import { isRecordingIndicator, type RecordingIndicator, type TranscriptionTiming, type SummaryTiming } from '../shared/types'
import type { MeetingReminders } from '../shared/preCall'

/** theme: light or dark regardless of the system; follows the system when left out. language: the interface's, the computer's when left out */
export type Settings = { theme?: 'light' | 'dark'; language?: string; /** what the person is called in their meetings; their Mac's full name when left out */ myName?: string;
  /** show their name instead of "You" on their own mic lines, here and in exports; off unless turned on */
  micUsesMyName?: boolean
  /** the first-run questions were shown (answered or put off): never asked again */
  welcomed?: boolean
  /** Only a new profile gets this marker; it survives permission restarts until onboarding finishes or a reminder choice is made. */
  reminderOnboarding?: 'pending' | 'notifications'
  /** Windows and Linux: private calendar addresses (iCal), sealed with the system's keychain where it has one (calendarLink) */
  calendarLinks?: Array<{ id: string; name: string; host: string; url: string }>
  granolaPromptHidden?: boolean
  /** Ciphertext from Electron safeStorage. Never returned to the renderer. */
  granolaKey?: string
  granolaConnection?: string
  /** An unfinished connected import. Zero means it can resume immediately. */
  granolaResumeAt?: number
  /** the intro screens were read or skipped (kept apart, so a restart halfway through goes on with the permissions) */
  introSeen?: boolean
  /** Recording notice accepted once per version: { version: number; at: number }; no key = consent missing */
  recordingNotice?: { version: number; at: number }
  /** The optional bigger notes model stays off until explicitly downloaded again. */
  notesUpgradeSkipped?: boolean
  /** The product tour was shown (skipped or finished): once after the first run, not asked again */
  tourSeen?: boolean
  /** no screen sets this: "whisper" turns Parakeet off and transcribes as before it existed (also YOGURT_ASR=whisper) */
  asr?: string
  /** a meeting was in a language Parakeet doesn't cover: the bigger whisper for this computer is kept (and fetched where it is missing) */
  asrWhisperWanted?: boolean
  /** meetings the small whisper read while the bigger one was still downloading: read again from their recordings once it is in (asr/reread.ts) */
  asrReread?: string[]
  /** Windows and Linux: the notes engine found the graphics card with Vulkan, not its default (CUDA) build (#32) */
  notesGpuBackend?: 'vulkan'
  /** Windows and Linux: the most layers this notes model may put on the graphics card, after it ran out of memory with more (#165); 0: the processor */
  notesGpuLayers?: { model: string; layers: number }
  /** home's Finish setup was put away while these were missing; it comes back only when something else is */
  setupDismissed?: import('./permissions').PermissionKind[]
  /** opens when the Mac starts; off unless the person said yes */
  openAtLogin?: boolean
  /** the native menu bar icon; on unless turned off */
  showInMenuBar?: boolean
  /** Show a meeting title beside the icon or in its tooltip. Defaults on. */
  showNextMeeting?: boolean
  recordingIndicator?: RecordingIndicator
  /** The switch saved by earlier versions. */
  showRecordingPill?: boolean
  /** the Dock icon; on unless turned off */
  showInDock?: boolean
  /** Legacy notification registration fields; current access is read from macOS. */
  notificationsAsked?: boolean
  notificationsAskedFor?: string[]
  /** Accessibility was asked for once (the Mac's prompt shows only the first time; after it, only System Settings) */
  axAsked?: boolean
  /** AI apps on this Mac (Claude, Cursor, …) may read meetings through MCP; off unless the person turned it on */
  aiApps?: boolean
  /** those AI apps may also change meetings, notes and a few settings (never delete for good); off unless turned on */
  aiAppChanges?: boolean
  /** ask before stopping when a linked meeting or call ends; on unless turned off */
  stopWhenCallEnds?: boolean
  detectMeetingsAutomatically?: boolean
  meetingReminders?: MeetingReminders
  /** a quiet reminder to ask everyone before recording; on unless turned off */
  recordingReminder?: boolean
  liveTranscript?: boolean
  transcriptionTiming?: TranscriptionTiming
  summaryTiming?: SummaryTiming
  /** beta (shared/beta.ts): after a meeting the speakers are told apart by voice (voices/); off unless turned on */
  tellSpeakersApart?: boolean
  /** GigaAM, in Settings → Recording & notes: after a meeting saved recordings in Russian are transcribed with it (asr/gigaam.ts).
   * Three states: true: always on; false: always off; no key: on when the meetings are in Russian (the spoken language or the interface's) */
  gigaam?: boolean
  /** which GigaAM model to use, a key of GIGAAM_MODELS (asr/gigaamModel.ts); not shown in the UI, defaults to DEFAULT_GIGAAM_MODEL */
  gigaamModel?: string
  /** Beta Ask, off unless enabled in Settings. */
  /** Credit on copied summaries and saved Markdown; on unless turned off. */
  includeRecordingCredit?: boolean
  /** keep audio after its transcript and summary are saved; on unless turned off */
  keepRecordings?: boolean
  /** Only meetings ending after this opt-out may lose their audio automatically. */
  recordingsOffAt?: number
  /** the mic to record with (its Core Audio UID); Auto, the Mac's own input, when left out or not plugged in */
  mic?: string
  /** Calendars excluded from Molva's agenda and meeting detection. Others stay visible. */
  hiddenCalendarIds?: string[]
  /** Hide events without a call link; off unless enabled. */
  hideEventsWithoutCallLink?: boolean
  /** names, products and acronyms to spell right in transcripts and notes (shared/jargon.ts) */
  jargon?: string[]
  /** explicit replacements: what was heard -> how to write it (shared/jargon.ts) */
  glossary?: import('../shared/jargon').GlossaryPair[]
  /** the language people speak in meetings: English only unless 'multi' or another language's code (shared/spoken.ts) */
  spoken?: Spoken
  /** the spoken language was written down once for a Russian interface (settings.ts): a language picked later is kept */
  spokenMigrated?: boolean
  /** the default for newly written summaries; the meeting's language when left out */
  summaryLanguage?: string
  /** a copy of each meeting goes to autoExportFolder as Markdown (autoExport.ts); off unless turned on */
  autoExport?: boolean
  autoExportFolder?: string
  /** the folder whose "Save earlier meetings" was answered: asked again only for a new folder */
  autoExportAsked?: string
  /** the folder of the last "Save Markdown…": the save panel opens there next time */
  shareExportFolder?: string
  /** first-use warnings shown: 'share' once before the first share, 'backup' before the first backup */
  outgoingNoticeShown?: string[]
  /** each meeting's recording goes to the folder too, next to its Markdown; off unless turned on */
  autoExportAudio?: boolean
  /** a folder with models already on this computer: Molva looks there before it downloads a model (modelsOnDisk.ts) */
  modelsFolder?: string
  /** new versions download by themselves; on unless turned off */
  autoUpdate?: boolean
  /** when the updater last fetched latest*.yml (ms): checks happen about once a day (updates.ts) */
  lastUpdateCheck?: number
  /** М-1 «Маски имён»: shows the mask's menu items and screens; off unless the person turned it on (after the intro) */
  maskEnabled?: boolean
  /** the first-run intro with its four caveats was accepted: { version, at }; enabling the mask requires it */
  maskIntroAccepted?: { version: number; at: number }
  /** the language the codes are written in ('app': the interface's) */
  maskCodeLanguage?: string
  /** sums stay visible; off hides them as [Сумма-1]-style codes */
  maskShowAmounts?: boolean
  /** what happens to a line with open questions: ask (the default) or cut the line whole */
  maskDoubtful?: 'ask' | 'cut'
  /** the person's own words that are never hidden; only on this computer, never in a backup */
  maskKeepWords?: string[] }

/** A missing welcome flag is not a fresh install; a profile with either settings or notes is already in use. */
export function beginReminderOnboarding(file: string): void {
  if (!existsSync(file) && !existsSync(join(dirname(file), 'yogurt.db'))) updateSettings(file, { reminderOnboarding: 'pending' })
}

/** The interface language is the default for speech; English remains the default outside Russian. */
export const spokenSetting = (s: Settings, locale = ''): Spoken => s.spoken === undefined && locale.split('-')[0].toLowerCase() === 'ru' ? 'ru' : spokenOf(s.spoken)

export const transcriptionTimingSetting = (s: Settings): TranscriptionTiming =>
  s.transcriptionTiming === 'manual' || s.transcriptionTiming === 'after-call' || s.transcriptionTiming === 'live' ? s.transcriptionTiming : s.liveTranscript === false ? 'after-call' : 'live'
export const summaryTimingSetting = (s: Settings): SummaryTiming => s.summaryTiming === 'manual' ? 'manual' : 'after-call'

export const summaryLanguageSetting = (s: Settings): string => isLocale(s.summaryLanguage) ? s.summaryLanguage : ''

/** "Ask before stopping recording when the meeting ends": on by default */
export const stopsWhenCallEnds = (s: Settings): boolean => s.stopWhenCallEnds !== false
export const meetingRemindersSetting = (s: Settings): MeetingReminders =>
  s.meetingReminders === 'off' || s.meetingReminders === 'on-call' || s.meetingReminders === 'before-calendar'
    ? s.meetingReminders : s.detectMeetingsAutomatically === false ? 'off' : 'on-call'
export const detectsMeetings = (s: Settings): boolean => meetingRemindersSetting(s) !== 'off'
export const includesRecordingCredit = (s: Settings): boolean => s.includeRecordingCredit !== false
/** "Tell speakers apart", in Settings → Beta: off unless the person turned it on */
export const tellsSpeakersApart = (s: Settings): boolean => betaOn(s, 'tellSpeakersApart')
/**
 * "Russian: GigaAM", in Settings → Recording & notes. Three states: on when the person turned it on, off when they
 * turned it off, and otherwise on for Russian: the language the meetings are in, or the interface's (the computer's)
 * when the spoken language was never picked. Another language (uk, multi, …) leaves it off, and the person can turn it on.
 */
export const gigaamOn = (s: Settings, locale: string): boolean => {
  if (s.gigaam === true) return true
  if (s.gigaam === false) return false
  const spoken = spokenSetting(s, locale)
  if (spoken === 'ru') return true
  if (spoken !== 'en') return false
  return locale.split('-')[0].toLowerCase() === 'ru'
}
/** the chosen GigaAM model, gigaam-v3-rnnt-punct unless settings.json says otherwise (a key of GIGAAM_MODELS) */
export const gigaamModelSetting = (s: Settings): string =>
  typeof s.gigaamModel === 'string' && s.gigaamModel in GIGAAM_MODEL_IDS ? s.gigaamModel : DEFAULT_GIGAAM_MODEL
/** how big the chosen GigaAM model is, in MB (247 for v4): what the setting says about the download */
export const gigaamSizeMbSetting = (s: Settings): number =>
  gigaamModelSizeMb(GIGAAM_MODEL_IDS[gigaamModelSetting(s) as keyof typeof GIGAAM_MODEL_IDS])
/** Bump when the recording rules change materially: everyone then sees the consent dialog again. */
export const RECORDING_NOTICE_VERSION = 1

/** Recording may start only after the person has accepted this version of the notice. */
export function recordingNoticeNeeded(settings: Pick<Settings, 'recordingNotice'>): boolean {
  return settings.recordingNotice?.version !== RECORDING_NOTICE_VERSION
}

export const recordingReminderOn = (s: Settings): boolean => s.recordingReminder !== false
export const hasOutgoingNotice = (s: Settings, kind: string): boolean => (s.outgoingNoticeShown ?? []).includes(kind)
/** Old recordings stay, even if their summaries are saved or rewritten after opting out. */
export const keepsRecording = (s: Settings, endedAt: number | null): boolean =>
  s.keepRecordings !== false || typeof s.recordingsOffAt !== 'number' || !Number.isFinite(s.recordingsOffAt) || endedAt == null || endedAt <= s.recordingsOffAt

export const autoUpdateOn = (s: Settings): boolean => s.autoUpdate === true

/** The Dock icon and the menu bar icon, as the person sees them: at least one stays visible, so the app always has an entry point. */
export type Visibility = { showInMenuBar: boolean; showInDock: boolean; recordingIndicator: RecordingIndicator }
/** Restore the Dock if both entry points are hidden. A Mac needs its menu bar indicator to turn the background control off. */
export function visibilityOf(s: Settings, os: string = process.platform): Visibility {
  const showInMenuBar = s.showInMenuBar !== false
  const choice = isRecordingIndicator(s.recordingIndicator) ? s.recordingIndicator : s.showRecordingPill === false ? 'off' : 'pill'
  const unavailable = (choice === 'off' && os === 'darwin' && !showInMenuBar) || (choice === 'notch' && os !== 'darwin')
  return { showInMenuBar, showInDock: !showInMenuBar || s.showInDock !== false, recordingIndicator: unavailable ? 'pill' : choice }
}

/** Upgrade the old switch and repair conflicting icon settings in one atomic write. */
export function migrateVisibility(file: string, s: Settings, os: string): Visibility {
  const visible = visibilityOf(s, os)
  if (s.showRecordingPill !== undefined || (s.recordingIndicator && s.recordingIndicator !== visible.recordingIndicator) || (visible.showInDock && s.showInDock === false)) {
    updateSettings(file, { showRecordingPill: undefined, recordingIndicator: visible.recordingIndicator === 'pill' ? undefined : visible.recordingIndicator,
      ...(visible.showInDock && { showInDock: undefined }) })
  }
  return visible
}

/** Kept for older profiles: a Russian interface means Russian meetings until a language is picked. */
export function migrateSpoken(file: string, s: Settings, locale: string): Settings {
  if (s.spokenMigrated || s.spoken !== undefined || locale.split('-')[0].toLowerCase() !== 'ru') return s
  return updateSettings(file, { spoken: 'ru', spokenMigrated: true })
}

export function loadSettings(path: string): Settings {
  try { return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {} } catch { return {} }
}
export function saveSettings(path: string, s: Settings) {
  // write-then-rename so a crash mid-save never leaves a half-written file
  writeFileSync(path + '.tmp', JSON.stringify(s, null, 2))
  renameSync(path + '.tmp', path)
}

/** Merge a patch into the saved settings; undefined values remove a key. */
export function updateSettings(path: string, patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(path), ...patch }
  saveSettings(path, next)
  return next
}

/** The language picked in Settings; the computer's when none (or one Molva no longer has) */
export const localeOf = (s: Settings, system: string): string => (isLocale(s.language) ? s.language : system)

/** Bump when the mask's first-run caveats change materially: everyone sees the dialog again. */
export const MASK_INTRO_VERSION = 1
/** The mask can only be on after its intro was accepted (settings.ts). */
export function maskIntroNeeded(s: Pick<Settings, 'maskIntroAccepted'>): boolean {
  return s.maskIntroAccepted?.version !== MASK_INTRO_VERSION
}
/** the mask's settings as the mask code reads them: defaults filled in */
export const maskCodeLanguageOf = (s: Pick<Settings, 'maskCodeLanguage'>, locale: string): string => (s.maskCodeLanguage && s.maskCodeLanguage !== 'app' ? s.maskCodeLanguage : locale)
export const maskShowAmountsOf = (s: Pick<Settings, 'maskShowAmounts'>): boolean => s.maskShowAmounts !== false
export const maskDoubtfulOf = (s: Pick<Settings, 'maskDoubtful'>): 'ask' | 'cut' => (s.maskDoubtful === 'cut' ? 'cut' : 'ask')
