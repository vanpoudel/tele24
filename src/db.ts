// Local storage for Tele24, kept in the browser's IndexedDB.
// Everything stays on this device; use Export / Import to back up or move it.

export interface Folder {
  id: string
  name: string
  color: FolderColor
  emoji: string
  createdAt: number
}

export const FOLDER_COLORS = ['mint', 'peach', 'butter', 'sky', 'lilac', 'blush'] as const
export type FolderColor = (typeof FOLDER_COLORS)[number]
export const FOLDER_EMOJI = ['🎬', '🎙️', '🌿', '🌟', '🍵', '🎤', '📺', '🪴', '🌈', '🧠', '💡', '🎯', '🐢', '🌵', '🐙', '🍋']

export interface Script {
  id: string
  title: string
  body: string
  folderId: string | null
  createdAt: number
  updatedAt: number
  /** Research notes (sources, why it's trending). Shown in the editor, never on the prompter. */
  notes?: string
}

export interface Backup {
  app: 'tele24'
  version: 1
  exportedAt: string
  folders: Folder[]
  scripts: Script[]
}

const DB_NAME = 'tele24'
const DB_VERSION = 1

let dbPromise: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('scripts')) {
          const s = db.createObjectStore('scripts', { keyPath: 'id' })
          s.createIndex('folderId', 'folderId')
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbPromise
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function store(name: 'folders' | 'scripts', mode: IDBTransactionMode = 'readonly') {
  const db = await open()
  return db.transaction(name, mode).objectStore(name)
}

export const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2)

export async function listFolders(): Promise<Folder[]> {
  const all = await promisify((await store('folders')).getAll() as IDBRequest<Folder[]>)
  return all.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export async function listScripts(): Promise<Script[]> {
  const all = await promisify((await store('scripts')).getAll() as IDBRequest<Script[]>)
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function putFolder(f: Folder) {
  await promisify((await store('folders', 'readwrite')).put(f))
}

export async function putScript(s: Script) {
  await promisify((await store('scripts', 'readwrite')).put(s))
}

export async function deleteScript(id: string) {
  await promisify((await store('scripts', 'readwrite')).delete(id))
}

/** Deletes a folder. Its scripts are kept and moved to "Unfiled". */
export async function deleteFolder(id: string) {
  const db = await open()
  const tx = db.transaction(['folders', 'scripts'], 'readwrite')
  tx.objectStore('folders').delete(id)
  const scripts = tx.objectStore('scripts')
  const all = await promisify(scripts.getAll() as IDBRequest<Script[]>)
  for (const s of all) if (s.folderId === id) scripts.put({ ...s, folderId: null })
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function exportBackup(): Promise<Backup> {
  return {
    app: 'tele24',
    version: 1,
    exportedAt: new Date().toISOString(),
    folders: await listFolders(),
    scripts: await listScripts(),
  }
}

/** Merges a backup into this device. Items with the same id are overwritten. */
export async function importBackup(data: unknown): Promise<{ folders: number; scripts: number }> {
  const b = data as Partial<Backup>
  if (!b || b.app !== 'tele24' || !Array.isArray(b.folders) || !Array.isArray(b.scripts)) {
    throw new Error('This file is not a Tele24 backup.')
  }
  for (const f of b.folders)
    if (f?.id && typeof f.name === 'string')
      await putFolder({ ...f, color: f.color ?? 'mint', emoji: f.emoji ?? '🎬' })
  for (const s of b.scripts) if (s?.id && typeof s.body === 'string') await putScript(s)
  return { folders: b.folders.length, scripts: b.scripts.length }
}

// ---- Prompter settings (small, so localStorage is fine) ----

export interface PrompterSettings {
  fontSize: number // px
  speed: number // 1–20 scale
  lineHeight: number // multiplier
  width: number // % of screen used for text
  mirror: boolean // flip horizontally for teleprompter glass
  flipVertical: boolean
  guide: boolean // reading line
  guidePosition: number // % from top
  countdown: number // seconds, 0 = off
  align: 'left' | 'center'
  theme: PrompterTheme
  mascot: boolean
}

export type PrompterTheme = 'mint' | 'lagoon' | 'night' | 'paper'

export const DEFAULT_SETTINGS: PrompterSettings = {
  fontSize: 56,
  speed: 4,
  lineHeight: 1.45,
  width: 80,
  mirror: false,
  flipVertical: false,
  guide: true,
  guidePosition: 30,
  countdown: 3,
  align: 'left',
  theme: 'mint',
  mascot: true,
}

const SETTINGS_KEY = 'tele24.settings'

export function loadSettings(): PrompterSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_SETTINGS }
}

export function saveSettings(s: PrompterSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
  } catch {
    /* ignore */
  }
}
