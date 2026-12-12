import { app, clipboard, ClipboardItem, dialog, ipcMain, ShareMenu, shell, type BrowserWindow } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileNameFor, toClipboard, toMarkdownFile, transcriptClipboard } from '../shared/exportNotes'
import { trimRange, trimmed } from '../shared/trim'
import type { Store } from './store'
import { isFake } from './paths'
import { t } from '../shared/i18n'
import { projectWebsite } from '../shared/project'
import { loadSettings, updateSettings, type Settings } from './settings'

/** the notes on the side shown, falling back to the person's own when the enhanced ones are not there */
function notesOf(store: Pick<Store, 'notes'>, id: string, side: unknown) {
  const { mine, enhanced } = store.notes(id)
  return side === 'enhanced' && enhanced != null ? { md: enhanced, summary: true } : { md: mine, summary: false }
}

/** "~/Documents/Meetings" for a toast; the whole path when it is not under the home folder */
export function shortPath(path: string): string {
  const home = homedir()
  return path === home || path.startsWith(home + '/') ? '~' + path.slice(home.length) : path
}

/** the meeting's file in the auto-export folder, when auto-export is on and it is still there */
function autoExportFolderFor(id: string, settings: Settings, indexFile: string | undefined): string | undefined {
  if (!settings.autoExport || !settings.autoExportFolder || !indexFile) return undefined
  try {
    const index = JSON.parse(readFileSync(indexFile, 'utf8')) as { files?: Record<string, { name?: string }> }
    const name = index.files?.[id]?.name
    if (name && existsSync(join(settings.autoExportFolder, name))) return settings.autoExportFolder
  } catch { /* no index yet, or a folder that went away */ }
  return undefined
}

/**
 * Copy and export. The window only says which meeting and which side; the text is built here from what is saved,
 * and the file goes where the save dialog says, never to a path the window made up.
 */
export function hookShare(d: {
  store: Pick<Store, 'meeting' | 'notes' | 'segments'>
  window: () => BrowserWindow | undefined
  includeRecordingCredit: () => boolean
  /** settings.json: the last export folder is kept beside the other settings */
  settingsFile?: string
  /** auto-export's index, to find a meeting's copy in its folder */
  autoExportIndexFile?: string
  /** the first save panel opens here; the Mac's Documents unless a test says otherwise */
  documents?: () => string
}) {
  /** where each meeting was last saved from the save panel (while the app runs) */
  const lastSaved = new Map<string, string>()
  const settings = () => (d.settingsFile ? loadSettings(d.settingsFile) : {} as Settings)
  const saveFolder = () => {
    const saved = settings().shareExportFolder
    if (saved && existsSync(saved)) return saved
    return d.documents?.() ?? app.getPath('documents')
  }
  /** the folder the Share menu's "Open folder with the saved meeting" opens, or null when nothing was saved there */
  const folderOf = (id: string): string | null => {
    const last = lastSaved.get(id)
    if (last && existsSync(last)) return dirname(last)
    const s = settings()
    // after a restart: the same meeting's file, as the save panel named it, in the last folder used
    const m = d.store.meeting(id)
    if (s.shareExportFolder && m) {
      const file = join(s.shareExportFolder, fileNameFor(m.title, m.startedAt))
      if (existsSync(file)) return s.shareExportFolder
    }
    return autoExportFolderFor(id, s, d.autoExportIndexFile) ?? null
  }
  const checked = (id: unknown): string | undefined => (typeof id === 'string' && d.store.meeting(id) ? id : undefined)

  ipcMain.handle('share:app-link', (event, x: unknown, y: unknown) => {
    const win = d.window()
    if (process.platform !== 'darwin' || !win || win.isDestroyed() || win.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) return false
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return false
    const zoom = event.sender.getZoomFactor()
    const [width, height] = win.getContentSize()
    new ShareMenu({ urls: [projectWebsite] }).popup({
      window: win,
      x: Math.max(0, Math.min(width - 1, Math.round(x * zoom))),
      y: Math.max(0, Math.min(height - 1, Math.round(y * zoom))),
    })
    return true
  })
  ipcMain.handle('share:copy', async (_e, id: unknown, what: unknown, side: unknown): Promise<'copied' | 'nothing' | 'failed'> => {
    if (typeof id !== 'string' || (what !== 'notes' && what !== 'transcript')) return 'nothing'
    const m = d.store.meeting(id)
    const notes = what === 'notes' ? notesOf(d.store, id, side) : null
    const data = notes
      ? toClipboard(notes.md, notes.summary && d.includeRecordingCredit())
      : transcriptClipboard(trimmed(d.store.segments(id), trimRange(m ?? {})))
    if (!data.text.trim()) return 'nothing'
    try {
      await clipboard.write([new ClipboardItem({ 'text/plain': data.text, 'text/html': data.html })])
      return 'copied'
    } catch (err) {
      console.error('copy failed', err)
      return 'failed'
    }
  })
  ipcMain.handle('share:save', async (_e, id: unknown, side: unknown): Promise<'saved' | 'cancelled' | 'failed'> => {
    const m = typeof id === 'string' ? d.store.meeting(id) : undefined
    if (!m) return 'failed'
    // tests name the file themselves; people get the Mac's save panel
    let path: string | undefined = isFake() ? process.env.YOGURT_EXPORT_PATH : undefined
    if (!path) {
      const opts = { title: t('Export Markdown'), defaultPath: join(saveFolder(), fileNameFor(m.title, m.startedAt)), filters: [{ name: 'Markdown', extensions: ['md'] }] }
      const win = d.window()
      const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
      if (r.canceled || !r.filePath) return 'cancelled'
      path = r.filePath
    }
    let staging: string | undefined
    try {
      // Stage on the destination's filesystem: a failed write must not truncate an earlier export.
      staging = await mkdtemp(join(dirname(path), '.yogurt-export-'))
      const file = join(staging, 'notes.md')
      await writeFile(file, toMarkdownFile(m, notesOf(d.store, m.id, side).md, d.store.segments(m.id), d.includeRecordingCredit()), 'utf8')
      await rename(file, path)
      lastSaved.set(m.id, path)
      if (d.settingsFile) updateSettings(d.settingsFile, { shareExportFolder: dirname(path) })
      return 'saved'
    } catch (err) {
      console.error('export failed', err)
      return 'failed'
    } finally {
      if (staging) await rm(staging, { recursive: true, force: true }).catch((err) => console.warn('export cleanup failed', err))
    }
  })
  /** the last export's path, for the "saved" toast: "~/Documents/<file>.md" */
  ipcMain.handle('share:last-saved', (_e, id: unknown): string | null => {
    const mid = checked(id)
    const path = mid && lastSaved.get(mid)
    return path && existsSync(path) ? shortPath(path) : null
  })
  /** "Show in Finder" (the File Explorer or Files elsewhere) for the last export of this meeting */
  ipcMain.handle('share:reveal', (_e, id: unknown): boolean => {
    const mid = checked(id)
    const path = mid && lastSaved.get(mid)
    if (!path || !existsSync(path)) return false
    shell.showItemInFolder(path)
    return true
  })
  /** the folder the Share menu may open for this meeting: its last export, or its auto-export copy */
  ipcMain.handle('share:folder', (_e: unknown, id: unknown): string | null => {
    const mid = checked(id)
    return mid ? folderOf(mid) : null
  })
  ipcMain.handle('share:open-folder', async (_e, id: unknown): Promise<boolean> => {
    const mid = checked(id)
    const folder = mid ? folderOf(mid) : null
    if (!folder || !existsSync(folder)) return false
    const err = await shell.openPath(folder)
    if (err) { console.warn('share: could not open the folder', err); return false }
    return true
  })
}
