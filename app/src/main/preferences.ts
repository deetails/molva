import { isRecordingIndicator, type RecordingIndicator } from '../shared/types'
import { BrowserWindow, ipcMain, nativeTheme } from 'electron'
import { BETA_FEATURES, betaOn, isBetaKey, type BetaKey } from '../shared/beta'
import { meetingRemindersSetting, detectsMeetings, includesRecordingCredit, loadSettings, localeOf, recordingReminderOn, spokenSetting, stopsWhenCallEnds, updateSettings, visibilityOf, summaryLanguageSetting, transcriptionTimingSetting, summaryTimingSetting, gigaamOn, gigaamSizeMbSetting } from './settings'
import { systemLocale } from './locale'
import { PERMISSION_KINDS, type PermissionKind, type Permissions } from './permissions'
import { firstRunPlan, missing, nudge } from '../shared/onboarding'
import type { OnboardingPlan } from '../shared/types'
import { cleanGlossary, cleanJargon } from '../shared/jargon'
import { isLocale, setLanguage } from '../shared/i18n'
import { isSpoken, type Spoken } from '../shared/spoken'

const isKind = (k: unknown): k is PermissionKind => PERMISSION_KINDS.includes(k as PermissionKind)

/**
 * Settings, the first run (intro and permissions) and home's Finish setup: permissions (read, asked, or their System Settings pane), open at login, theme.
 * ask: whether this run may show the first run at all (fake mode only when a test sets the permissions).
 */
/** the first-run screens are on screen now (intro or permission steps, not yet finished): no call is offered meanwhile */
let firstRunShowing = false
export const onboardingShowing = (): boolean => firstRunShowing

export function hookPreferences(d: { file: string; permissions: Permissions; ask: boolean; setLogin(on: boolean): void; setTrayVisible(on: boolean): void; setShowNextMeeting(on: boolean): void; setDockVisible(on: boolean): void; loginOn(saved: boolean | undefined): boolean; /** the Mac's full name */ macName(): string
  /** quit and open again, for a permission the Mac applies only then; false when it can't now (recording) */
  relaunch(): boolean
  /** fake mode: a slow start, so tests see the launch screen */
  slowStartMs?: number
  detectionChanged?(on: boolean): void
  usedGranola?: boolean
  recordingIndicatorChanged?(value: RecordingIndicator): void
  notchAvailable?(): boolean
  /** a beta feature was turned on or off (shared/beta.ts) */
  betaChanged?(key: BetaKey, on: boolean): void
  /** the spoken language changed: the meeting being recorded follows it where it can */
  onSpoken?: (v: Spoken) => void
  /** GigaAM was turned on or off in Settings → Recording & notes */
  gigaamChanged?: (on: boolean) => void
  /** the permissions this computer has (supportedKinds in platform.ts); a Mac has them all */
  kinds?: readonly PermissionKind[]; os?: string
  /** rebuild the Mac's menu bar when the first run starts or stops showing (its tour item appears/disappears) */
  menuChanged?(): void
  /** Windows and Linux: whether a calendar link is connected (the first run asks for one while none is) */
  calendarLinked?: () => boolean
  /** Any usable calendar, including a link on Mac; permission alone does not mean one is connected. */
  calendarConnected?: () => Promise<boolean> }) {
  const kinds = d.kinds ?? PERMISSION_KINDS
  const os = d.os ?? process.platform
  let plan: Promise<OnboardingPlan> | undefined
  const replayIntro = (): OnboardingPlan => {
    firstRunShowing = true
    d.menuChanged?.()
    return { intro: true, steps: [] }
  }
  // asked once per launch, so the list doesn't shrink under the person as they answer
  ipcMain.handle('onboarding:plan', () => (plan ??= (async () => {
    if (d.slowStartMs) await new Promise((r) => setTimeout(r, d.slowStartMs))
    const s = loadSettings(d.file)
    if (s.welcomed && s.introSeen === false) return replayIntro()
    if (!d.ask || s.welcomed) return { intro: false, steps: [] }
    const p = await firstRunPlan({ granola: d.usedGranola && !s.granolaPromptHidden, ask: d.ask, welcomed: !!s.welcomed, introSeen: !!s.introSeen, status: await d.permissions.status(), kinds, ...(d.calendarLinked ? { calendarLink: { linked: d.calendarLinked() } } : {}) })
    const wasShowing = firstRunShowing
    firstRunShowing = p.intro || p.steps.length > 0 || !!p.granola
    if (firstRunShowing !== wasShowing) d.menuChanged?.()
    if (!firstRunShowing && s.reminderOnboarding) await finishOnboarding()
    return p
  })()))
  ipcMain.handle('onboarding:intro-seen', () => { updateSettings(d.file, { introSeen: true }) })
  ipcMain.handle('onboarding:replay', () => {
    updateSettings(d.file, { introSeen: false })
    const replay = replayIntro()
    plan = Promise.resolve(replay)
    return replay
  })
  async function finishOnboarding() {
    const before = loadSettings(d.file)
    let enroll = false
    if (d.ask && !before.welcomed && before.reminderOnboarding === 'notifications' && before.meetingReminders === undefined && detectsMeetings(before)) {
      try { enroll = (await d.permissions.status()).notifications === 'granted' && await d.calendarConnected?.() === true } catch { /* Unknown permission or calendar leaves today's default. */ }
    }
    const latest = loadSettings(d.file)
    // Settings may have changed while native permission/calendar reads were pending.
    enroll = enroll && !latest.welcomed && latest.reminderOnboarding === 'notifications' && latest.meetingReminders === undefined && detectsMeetings(latest)
    updateSettings(d.file, { welcomed: true, reminderOnboarding: undefined, ...(enroll ? { meetingReminders: 'before-calendar' as const } : {}) })
    firstRunShowing = false
    plan = Promise.resolve({ intro: false, steps: [] })
    if (enroll) d.detectionChanged?.(true)
    d.menuChanged?.()
  }
  ipcMain.handle('onboarding:done', finishOnboarding)
  // home's Finish setup: what wasn't put away (fake mode, like the first run, only when a test sets the permissions)
  ipcMain.handle('onboarding:nudge', async () => (d.ask ? nudge(await d.permissions.status(), loadSettings(d.file).setupDismissed ?? [], kinds) : []))
  ipcMain.handle('onboarding:dismiss-nudge', async () => {
    updateSettings(d.file, { setupDismissed: missing(await d.permissions.status(), kinds).map((m) => m.kind) })
  })
  ipcMain.handle('onboarding:restore-nudge', () => { updateSettings(d.file, { setupDismissed: [] }) })
  // the product tour: shown once after the first run, and again from the menu
  // a missing tourSeen or false means it still has to be shown
  ipcMain.handle('onboarding:tour-state', () => ({ seen: loadSettings(d.file).tourSeen === true }))
  // skipped or finished: never shown again on its own
  ipcMain.handle('onboarding:tour-done', () => { updateSettings(d.file, { tourSeen: true }) })
  // the menu asked for it again: one request, opens now, the first run is untouched
  const tourAgain = () => {
    updateSettings(d.file, { tourSeen: false })
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('tour:open')
  }
  ipcMain.handle('onboarding:tour-again', tourAgain)
  ipcMain.handle('permissions:relaunch', () => d.relaunch())
  ipcMain.handle('permissions:status', () => d.permissions.status())
  // Record the onboarding Allow/Open Settings action, not merely an already-granted OS status.
  const notificationChoice = (kind: PermissionKind) => {
    if (kind !== 'notifications' || !d.ask || !firstRunShowing) return
    const s = loadSettings(d.file)
    if (!s.welcomed && s.reminderOnboarding === 'pending') updateSettings(d.file, { reminderOnboarding: 'notifications' })
  }
  ipcMain.handle('permissions:request', (_e, k: unknown) => {
    if (!isKind(k)) return 'unknown'
    notificationChoice(k)
    return d.permissions.request(k)
  })
  ipcMain.handle('permissions:open', (_e, k: unknown) => { if (isKind(k)) { notificationChoice(k); return d.permissions.openSettings(k) } })
  const read = () => {
    const s = loadSettings(d.file)
    const visible = visibilityOf(s, os)
    const locale = localeOf(s, systemLocale())
    // what the Mac says, so a change in System Settings shows here
    // locale: every window (main, card, widget) shows the interface language
    // language: the one picked ('' is the Mac's); locale: the one in use; systemLocale: the Mac's, for the picker
    return { meetingReminders: meetingRemindersSetting(s), detectMeetingsAutomatically: detectsMeetings(s), theme: s.theme ?? 'system', openAtLogin: d.loginOn(s.openAtLogin), showInMenuBar: visible.showInMenuBar, showNextMeeting: s.showNextMeeting !== false, recordingIndicator: visible.recordingIndicator, notchAvailable: os === 'darwin' && !!d.notchAvailable?.(), appVisibility: !visible.showInMenuBar ? 'dock' : visible.showInDock ? 'both' : 'menu-bar', language: isLocale(s.language) ? s.language : '', locale, systemLocale: systemLocale(), myName: s.myName?.trim() || d.macName(), myNameSet: !!s.myName?.trim(), micUsesMyName: s.micUsesMyName === true, macName: d.macName(), stopWhenCallEnds: stopsWhenCallEnds(s), recordingReminder: recordingReminderOn(s), liveTranscript: transcriptionTimingSetting(s) === 'live', transcriptionTiming: transcriptionTimingSetting(s), summaryTiming: summaryTimingSetting(s), includeRecordingCredit: includesRecordingCredit(s), beta: Object.fromEntries(BETA_FEATURES.map((f) => [f.key, betaOn(s, f.key)])) as Record<BetaKey, boolean>, gigaam: gigaamOn(s, locale), gigaamSizeMb: gigaamSizeMbSetting(s), keepRecordings: s.keepRecordings !== false, jargon: cleanJargon(s.jargon), glossary: cleanGlossary(s.glossary), spoken: spokenSetting(s, locale), summaryLanguage: summaryLanguageSetting(s) }
  }
  ipcMain.handle('settings:get', read)
  let reminderChange = 0
  ipcMain.handle('settings:detect-meetings', (_e, on: unknown) => {
    if (typeof on !== 'boolean') return
    reminderChange++
    const s = loadSettings(d.file)
    if (s.reminderOnboarding) updateSettings(d.file, { reminderOnboarding: undefined })
    if (on === detectsMeetings(s)) return
    updateSettings(d.file, { detectMeetingsAutomatically: on ? undefined : false, meetingReminders: undefined })
    d.detectionChanged?.(on)
  })
  ipcMain.handle('settings:meeting-reminders', async (_e, value: unknown) => {
    if (value !== 'off' && value !== 'on-call' && value !== 'before-calendar') return
    const change = ++reminderChange
    const s = loadSettings(d.file)
    if (s.reminderOnboarding) updateSettings(d.file, { reminderOnboarding: undefined })
    if (value === meetingRemindersSetting(s)) return
    if (value === 'before-calendar') await d.permissions.request('notifications')
    if (change !== reminderChange) return
    updateSettings(d.file, { meetingReminders: value, detectMeetingsAutomatically: value === 'off' ? false : undefined })
    d.detectionChanged?.(value !== 'off')
  })
  // what the person is called in meetings (who "You" is when naming voices); blank: the Mac's full name again
  ipcMain.handle('settings:mic-uses-my-name', (_e, on: unknown) => {
    if (typeof on !== 'boolean') return
    updateSettings(d.file, { micUsesMyName: on ? true : undefined })
  })
  ipcMain.handle('settings:name', (_e, v: unknown) => {
    if (typeof v !== 'string') return
    const name = v.replace(/\s+/g, ' ').trim().slice(0, 80)
    updateSettings(d.file, { myName: name && name !== d.macName() ? name : undefined })
  })
  // the interface language, applied at once: main's menus and notices, and every open window ('' is the Mac's)
  ipcMain.handle('settings:language', (_e, v: unknown) => {
    if (v !== '' && !isLocale(v)) return
    const before = loadSettings(d.file)
    const wasOn = gigaamOn(before, localeOf(before, systemLocale()))
    const locale = localeOf(updateSettings(d.file, { language: v || undefined }), systemLocale())
    setLanguage(locale)
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('settings:language', locale)
    // the interface's language can decide whether GigaAM is on (nothing said about it in settings.json)
    const after = loadSettings(d.file)
    const isOn = gigaamOn(after, locale)
    if (isOn !== wasOn) d.gigaamChanged?.(isOn)
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('settings:gigaam-state', isOn)
    return locale
  })
  // '' is the meeting's own language; true: saved
  const setSummaryLanguage = (v: unknown): boolean => {
    if (v !== '' && !isLocale(v)) return false
    updateSettings(d.file, { summaryLanguage: v || undefined })
    return true
  }
  ipcMain.handle('settings:summary-language', (_e, v: unknown) => { setSummaryLanguage(v) })
  ipcMain.handle('settings:theme', (_e, v: unknown) => {
    if (v !== 'light' && v !== 'dark' && v !== 'system') return
    updateSettings(d.file, { theme: v === 'system' ? undefined : v })
    nativeTheme.themeSource = v
  })
  // on is the default, so only off is written down
  ipcMain.handle('settings:auto-stop', (_e, on: unknown) => {
    if (typeof on !== 'boolean') return
    updateSettings(d.file, { stopWhenCallEnds: on ? undefined : false })
  })
  const setTranscriptionTiming = (value: unknown) => {
    if (value !== 'live' && value !== 'after-call' && value !== 'manual') return false
    updateSettings(d.file, { transcriptionTiming: value, liveTranscript: value === 'live' ? undefined : false })
    return true
  }
  const setSummaryTiming = (value: unknown) => {
    if (value !== 'after-call' && value !== 'manual') return false
    updateSettings(d.file, { summaryTiming: value })
    return true
  }
  ipcMain.handle('settings:transcription-timing', (_e, value: unknown) => { setTranscriptionTiming(value) })
  ipcMain.handle('settings:summary-timing', (_e, value: unknown) => { setSummaryTiming(value) })
  ipcMain.handle('settings:live-transcript', (_e, on: unknown) => {
    if (typeof on === 'boolean') setTranscriptionTiming(on ? 'live' : 'after-call')
  })
  ipcMain.handle('settings:recording-reminder', (_e, on: unknown) => {
    if (typeof on !== 'boolean') return
    updateSettings(d.file, { recordingReminder: on ? undefined : false })
  })
  ipcMain.handle('settings:recording-credit', (_e, on: unknown) => {
    if (typeof on === 'boolean') updateSettings(d.file, { includeRecordingCredit: on ? undefined : false })
  })
  // Settings → Beta: only the features there are, each off unless turned on (nothing is stored for off)
  ipcMain.handle('settings:beta', (_e, key: unknown, on: unknown) => {
    if (!isBetaKey(key) || typeof on !== 'boolean') return
    updateSettings(d.file, { [key]: on ? true : undefined })
    d.betaChanged?.(key, on)
  })
  // GigaAM, in Settings → Recording & notes: off is written as false, so it stays off
  ipcMain.handle('settings:gigaam', (_e, on: unknown) => {
    if (typeof on !== 'boolean') return
    updateSettings(d.file, { gigaam: on })
    d.gigaamChanged?.(on)
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('settings:gigaam-state', on)
  })
  ipcMain.handle('settings:keep-recordings', (_e, on: unknown) => {
    if (typeof on !== 'boolean') return
    const s = loadSettings(d.file)
    updateSettings(d.file, { keepRecordings: on ? undefined : false,
      recordingsOffAt: on ? undefined : s.keepRecordings === false && s.recordingsOffAt != null ? s.recordingsOffAt : Date.now() })
  })
  // the whole list each time, cleaned the same way the page cleans it; what was kept comes back
  const setJargon = (v: unknown): string[] => {
    const jargon = cleanJargon(v)
    updateSettings(d.file, { jargon: jargon.length ? jargon : undefined })
    return jargon
  }
  ipcMain.handle('settings:jargon', (_e, v: unknown) => setJargon(v))
  // the glossary's extra replacements, cleaned like the page does
  const setGlossary = (v: unknown): unknown[] => {
    const glossary = cleanGlossary(v)
    updateSettings(d.file, { glossary: glossary.length ? glossary : undefined })
    return glossary
  }
  ipcMain.handle('settings:glossary', (_e, v: unknown) => setGlossary(v))
  // English only is the default outside Russian; Russian interfaces use the Russian default instead.
  const setSpoken = (v: unknown): boolean => {
    if (!isSpoken(v)) return false
    const before = loadSettings(d.file)
    const wasOn = gigaamOn(before, localeOf(before, systemLocale()))
    updateSettings(d.file, { spoken: v === 'ru' && localeOf(before, systemLocale()).split('-')[0].toLowerCase() === 'ru' ? undefined : v })
    d.onSpoken?.(v)
    // the language of the meetings can decide whether GigaAM is on (nothing said about it in settings.json)
    const after = loadSettings(d.file)
    const isOn = gigaamOn(after, localeOf(after, systemLocale()))
    if (isOn !== wasOn) d.gigaamChanged?.(isOn)
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('settings:gigaam-state', isOn)
    return true
  }
  ipcMain.handle('settings:spoken', (_e, v: unknown) => { setSpoken(v) })
  ipcMain.handle('settings:menu-bar', (_e, on: unknown) => {
    if (os === 'darwin' || typeof on !== 'boolean') return
    updateSettings(d.file, { showInMenuBar: on ? undefined : false })
    d.setTrayVisible(on)
  })
  ipcMain.handle('settings:next-meeting', (_e, on: unknown) => {
    if (typeof on !== 'boolean') return
    updateSettings(d.file, { showNextMeeting: on ? undefined : false })
    d.setShowNextMeeting(on)
  })
  const setRecordingIndicator = (value: RecordingIndicator) => {
    const settings = loadSettings(d.file)
    const { recordingIndicator } = visibilityOf({ ...settings, recordingIndicator: value }, os)
    const saved = recordingIndicator === 'pill' ? undefined : recordingIndicator
    if (settings.recordingIndicator === saved && settings.showRecordingPill === undefined) return
    updateSettings(d.file, { recordingIndicator: saved, showRecordingPill: undefined })
    if (visibilityOf(settings, os).recordingIndicator !== recordingIndicator) d.recordingIndicatorChanged?.(recordingIndicator)
  }
  ipcMain.handle('settings:recording-indicator', (_e, value: unknown) => {
    if (isRecordingIndicator(value) && (value !== 'notch' || (os === 'darwin' && d.notchAvailable?.()))) setRecordingIndicator(value)
  })
  ipcMain.handle('settings:visibility', (_e, choice: unknown) => {
    if (os !== 'darwin' || (choice !== 'both' && choice !== 'menu-bar' && choice !== 'dock')) return
    const menuBar = choice !== 'dock', dock = choice !== 'menu-bar'
    // Show the kept entry points before saving or hiding either one.
    if (menuBar) d.setTrayVisible(true)
    if (dock) d.setDockVisible(true)
    const restorePill = !menuBar && visibilityOf(loadSettings(d.file), os).recordingIndicator === 'off'
    updateSettings(d.file, {
      showInMenuBar: menuBar ? undefined : false, showInDock: dock ? undefined : false,
      ...(restorePill && { recordingIndicator: undefined, showRecordingPill: undefined }),
    })
    if (!menuBar) {
      if (restorePill) d.recordingIndicatorChanged?.('pill')
      d.setTrayVisible(false)
    }
    if (!dock) d.setDockVisible(false)
  })
  ipcMain.handle('settings:login', (_e, on: unknown) => {
    const yes = on === true
    updateSettings(d.file, { openAtLogin: yes })
    d.setLogin(yes)
  })
  // AI apps (MCP) read and change these the same way Settings does
  return { setRecordingIndicator, read, setJargon, setSpoken, setSummaryLanguage, setTranscriptionTiming, setSummaryTiming,
    /** the menu asked for the tour again: it opens now, and the first run is untouched */
    tourAgain }
}
