import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type Folder,
  type FolderColor,
  type Script,
  FOLDER_COLORS,
  FOLDER_EMOJI,
  deleteFolder,
  deleteScript,
  exportBackup,
  importBackup,
  listFolders,
  listScripts,
  putFolder,
  putScript,
  uid,
} from './db'
import { Icon } from './components/Icon'
import { Teli } from './components/Teli'
import { Prompter } from './components/Prompter'
import { Remote } from './components/Remote'
import { IdeaStudio } from './components/IdeaStudio'
import { type Idea, ideaNotes } from './ideas'
import { openDisplayWindow } from './link'
import { countWords, readTime } from './speed'

type Filter = { kind: 'all' } | { kind: 'unfiled' } | { kind: 'folder'; id: string }
type Pane = 'folders' | 'scripts' | 'editor'

const SAMPLE = `Hey there, welcome to Tele24!

This is your first script. Press the big mint button and I'll start rolling, nice and slow.

Tap the screen, or press the space bar, to pause whenever you need a breather. Use the arrow keys to go faster or slower, and the plus and minus keys to make the words bigger or smaller.

Paste your own words over this text, pop it in a folder, and you're ready to film.

Take a breath. You've got this.`

const GREETINGS = [
  'Ready when you are.',
  'Deep breath. Lights, words, action.',
  'Your words, rolling gently.',
  'Say it like you mean it.',
  'No rush. Teli will wait.',
]

function useIsNarrow() {
  const q = '(max-width: 860px)'
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const fn = () => setNarrow(m.matches)
    m.addEventListener('change', fn)
    return () => m.removeEventListener('change', fn)
  }, [])
  return narrow
}

export default function App() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const fn = () => setHash(location.hash)
    window.addEventListener('hashchange', fn)
    return () => window.removeEventListener('hashchange', fn)
  }, [])
  const displayId = hash.startsWith('#display/') ? hash.slice('#display/'.length) : null
  return displayId ? <DisplayWindow key={displayId} scriptId={displayId} /> : <Library />
}

/** The window that sits on the second screen (e.g. an Elgato Prompter) in two-screen mode. */
function DisplayWindow({ scriptId }: { scriptId: string }) {
  const [script, setScript] = useState<Script | null | undefined>(undefined)
  useEffect(() => {
    document.title = 'Tele24 · Prompter screen'
    listScripts().then((all) => setScript(all.find((s) => s.id === scriptId) ?? null))
  }, [scriptId])
  if (script === undefined) return null
  if (!script)
    return (
      <div className="empty empty--display">
        <Teli size={110} mood="wow" />
        <p className="empty__title">Teli can’t find that script.</p>
        <p className="empty__body">Close this window and press “On my Prompter” again.</p>
      </div>
    )
  return <Prompter script={script} linked onExit={() => window.close()} />
}

function Library() {
  const [folders, setFolders] = useState<Folder[]>([])
  const [scripts, setScripts] = useState<Script[]>([])
  const [loaded, setLoaded] = useState(false)
  const [filter, setFilter] = useState<Filter>({ kind: 'all' })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [playing, setPlaying] = useState<Script | null>(null)
  const [remote, setRemote] = useState<{ script: Script; placed: string | null } | null>(null)
  const [studio, setStudio] = useState(false)
  const [pane, setPane] = useState<Pane>('scripts')
  const [folderDialog, setFolderDialog] = useState<Folder | 'new' | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; body: string; action: () => void } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const narrow = useIsNarrow()
  const greeting = useMemo(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)], [])

  const refresh = useCallback(async () => {
    const [f, s] = await Promise.all([listFolders(), listScripts()])
    setFolders(f)
    setScripts(s)
    return { f, s }
  }, [])

  // First load: seed a friendly sample script if the library is empty.
  useEffect(() => {
    ;(async () => {
      const { s } = await refresh()
      if (s.length === 0 && !localStorage.getItem('tele24.seeded')) {
        const now = Date.now()
        const folder: Folder = { id: uid(), name: 'Getting started', color: 'mint', emoji: '🌿', createdAt: now }
        const script: Script = {
          id: uid(),
          title: 'Hello from Teli',
          body: SAMPLE,
          folderId: folder.id,
          createdAt: now,
          updatedAt: now,
        }
        await putFolder(folder)
        await putScript(script)
        localStorage.setItem('tele24.seeded', '1')
        await refresh()
        setSelectedId(script.id)
      } else if (s[0]) {
        setSelectedId(s[0].id)
      }
      setLoaded(true)
    })()
  }, [refresh])

  const flash = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2400)
  }

  const folderById = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return scripts.filter((s) => {
      if (filter.kind === 'unfiled' && s.folderId) return false
      if (filter.kind === 'folder' && s.folderId !== filter.id) return false
      if (!q) return true
      return s.title.toLowerCase().includes(q) || s.body.toLowerCase().includes(q)
    })
  }, [scripts, filter, query])

  const selected = scripts.find((s) => s.id === selectedId) ?? null

  const countFor = (f: Filter) =>
    f.kind === 'all'
      ? scripts.length
      : f.kind === 'unfiled'
        ? scripts.filter((s) => !s.folderId).length
        : scripts.filter((s) => s.folderId === f.id).length

  async function newScript() {
    const now = Date.now()
    const s: Script = {
      id: uid(),
      title: '',
      body: '',
      folderId: filter.kind === 'folder' ? filter.id : null,
      createdAt: now,
      updatedAt: now,
    }
    await putScript(s)
    await refresh()
    setSelectedId(s.id)
    setQuery('')
    setPane('editor')
  }

  // Edits are applied to state immediately and saved shortly after typing stops.
  const saveTimer = useRef<number | null>(null)
  const pending = useRef<Script | null>(null)
  const flushSave = useCallback(async () => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = null
    if (pending.current) {
      const s = pending.current
      pending.current = null
      await putScript(s)
    }
  }, [])

  function updateScript(patch: Partial<Script>, immediate = false) {
    if (!selected) return
    const next = { ...selected, ...patch, updatedAt: Date.now() }
    setScripts((all) => all.map((s) => (s.id === next.id ? next : s)))
    pending.current = next
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    if (immediate) flushSave()
    else saveTimer.current = window.setTimeout(flushSave, 350)
  }

  useEffect(() => {
    const fn = () => {
      if (pending.current) flushSave()
    }
    window.addEventListener('beforeunload', fn)
    return () => window.removeEventListener('beforeunload', fn)
  }, [flushSave])

  async function removeScript(s: Script) {
    setConfirm({
      title: 'Delete this script?',
      body: `“${s.title || 'Untitled script'}” will be gone for good from this device.`,
      action: async () => {
        await flushSave()
        await deleteScript(s.id)
        const { s: rest } = await refresh()
        setSelectedId(rest[0]?.id ?? null)
        setPane('scripts')
        flash('Script deleted')
      },
    })
  }

  async function saveFolder(data: { name: string; color: FolderColor; emoji: string }, existing?: Folder) {
    const f: Folder = existing
      ? { ...existing, ...data }
      : { id: uid(), createdAt: Date.now(), ...data }
    await putFolder(f)
    await refresh()
    setFolderDialog(null)
    if (!existing) {
      setFilter({ kind: 'folder', id: f.id })
      if (narrow) setPane('scripts')
    }
    flash(existing ? 'Folder updated' : `${f.emoji} ${f.name} is ready`)
  }

  function removeFolder(f: Folder) {
    const n = scripts.filter((s) => s.folderId === f.id).length
    setConfirm({
      title: `Delete “${f.name}”?`,
      body: n
        ? `The folder goes, but its ${n} script${n === 1 ? '' : 's'} will be kept in Unfiled.`
        : 'It’s empty, so nothing else changes.',
      action: async () => {
        await deleteFolder(f.id)
        await refresh()
        setFilter({ kind: 'all' })
        setFolderDialog(null)
        flash('Folder deleted')
      },
    })
  }

  async function doExport() {
    await flushSave()
    const data = await exportBackup()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `tele24-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
    flash('Backup downloaded')
  }

  const fileInput = useRef<HTMLInputElement>(null)
  async function doImport(file: File) {
    try {
      const res = await importBackup(JSON.parse(await file.text()))
      await refresh()
      flash(`Imported ${res.scripts} script${res.scripts === 1 ? '' : 's'}`)
    } catch (e) {
      flash(e instanceof Error ? e.message : 'That file could not be read')
    }
  }

  async function play(s: Script) {
    await flushSave()
    setPlaying(s)
  }

  const DAILY = 'Daily ideas'
  const dailyFolder = folders.find((f) => f.name === DAILY)
  const recentTitles = dailyFolder
    ? scripts.filter((s) => s.folderId === dailyFolder.id).slice(0, 15).map((s) => s.title)
    : []

  async function saveIdeas(ideas: Idea[]): Promise<Script[]> {
    let folder = dailyFolder
    if (!folder) {
      folder = { id: uid(), name: DAILY, color: 'butter', emoji: '🌟', createdAt: Date.now() }
      await putFolder(folder)
    }
    const now = Date.now()
    const made: Script[] = ideas.map((idea, i) => ({
      id: uid(),
      title: idea.title,
      body: idea.script.trim(),
      notes: ideaNotes(idea),
      folderId: folder!.id,
      createdAt: now + (ideas.length - i),
      updatedAt: now + (ideas.length - i),
    }))
    for (const m of made) await putScript(m)
    await refresh()
    setFilter({ kind: 'folder', id: folder.id })
    if (made[0]) setSelectedId(made[0].id)
    return made
  }

  async function sendToScreen(s: Script) {
    await flushSave()
    const { win, placed } = await openDisplayWindow(s.id)
    setRemote({ script: s, placed: win ? placed : null })
  }

  const filterLabel =
    filter.kind === 'all'
      ? 'All scripts'
      : filter.kind === 'unfiled'
        ? 'Unfiled'
        : (folderById.get(filter.id)?.name ?? 'Folder')

  const pick = (f: Filter) => {
    setFilter(f)
    if (narrow) setPane('scripts')
  }

  const show = (p: Pane) => !narrow || pane === p

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <Teli size={42} mood="happy" />
          <div>
            <div className="brand__name">Tele24</div>
            <div className="brand__tag">{greeting}</div>
          </div>
        </div>
        <div className="topbar__actions">
          <button className="btn btn--mint ideas-btn" onClick={() => setStudio(true)} title="Find viral video ideas and get fresh scripts">
            <span aria-hidden="true">✨</span> <span>Today’s ideas</span>
          </button>
          <button className="btn btn--ghost" onClick={() => fileInput.current?.click()} title="Import a backup file">
            <Icon name="upload" /> <span className="hide-sm">Import</span>
          </button>
          <button className="btn btn--ghost" onClick={doExport} title="Download a backup of everything">
            <Icon name="download" /> <span className="hide-sm">Backup</span>
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) doImport(f)
              e.target.value = ''
            }}
          />
        </div>
      </header>

      <main className={`layout ${narrow ? `layout--narrow pane-${pane}` : ''}`}>
        {show('folders') && (
          <aside className="panel folders">
            <div className="panel__head">
              <h2>Folders</h2>
              <button className="icon-btn" onClick={() => setFolderDialog('new')} aria-label="New folder" title="New folder">
                <Icon name="plus" />
              </button>
            </div>
            <nav className="folder-list">
              <FolderChip
                emoji="📚"
                color="sky"
                label="All scripts"
                count={countFor({ kind: 'all' })}
                active={filter.kind === 'all'}
                onClick={() => pick({ kind: 'all' })}
              />
              <FolderChip
                emoji="📥"
                color="butter"
                label="Unfiled"
                count={countFor({ kind: 'unfiled' })}
                active={filter.kind === 'unfiled'}
                onClick={() => pick({ kind: 'unfiled' })}
              />
              {folders.length > 0 && <div className="folder-list__rule" />}
              {folders.map((f) => (
                <FolderChip
                  key={f.id}
                  emoji={f.emoji}
                  color={f.color}
                  label={f.name}
                  count={countFor({ kind: 'folder', id: f.id })}
                  active={filter.kind === 'folder' && filter.id === f.id}
                  onClick={() => pick({ kind: 'folder', id: f.id })}
                  onEdit={() => setFolderDialog(f)}
                />
              ))}
              <button className="folder-add" onClick={() => setFolderDialog('new')}>
                <Icon name="plus" size={16} /> Make a folder
              </button>
            </nav>
          </aside>
        )}

        {show('scripts') && (
          <section className="panel scripts">
            <div className="panel__head">
              {narrow && (
                <button className="icon-btn" onClick={() => setPane('folders')} aria-label="Show folders">
                  <Icon name="folder" />
                </button>
              )}
              <h2 className="truncate">{filterLabel}</h2>
              <button className="btn btn--mint btn--sm" onClick={newScript}>
                <Icon name="plus" size={16} /> New script
              </button>
            </div>
            <label className="search">
              <Icon name="search" size={16} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a script…"
                aria-label="Search scripts"
              />
              {query && (
                <button className="search__clear" onClick={() => setQuery('')} aria-label="Clear search">
                  <Icon name="close" size={14} />
                </button>
              )}
            </label>
            <ul className="script-list">
              {visible.map((s, i) => {
                const f = s.folderId ? folderById.get(s.folderId) : undefined
                const words = countWords(s.body)
                return (
                  <li key={s.id} style={{ ['--tilt' as string]: `${(i % 3) - 1}deg` }}>
                    <button
                      className={`script-card ${s.id === selectedId ? 'is-active' : ''}`}
                      onClick={() => {
                        setSelectedId(s.id)
                        if (narrow) setPane('editor')
                      }}
                    >
                      <span className={`script-card__tab c-${f?.color ?? 'none'}`}>{f?.emoji ?? '📄'}</span>
                      <span className="script-card__main">
                        <span className="script-card__title">{s.title || 'Untitled script'}</span>
                        <span className="script-card__snippet">{s.body.trim().slice(0, 90) || 'Nothing here yet'}</span>
                        <span className="script-card__meta">
                          {words} words · about {readTime(words)}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            {loaded && visible.length === 0 && (
              <div className="empty">
                <Teli size={84} mood={query ? 'wow' : 'sleepy'} />
                <p className="empty__title">{query ? 'Nothing matches that.' : 'This spot is a little quiet.'}</p>
                <p className="empty__body">
                  {query ? 'Try another word, or clear the search.' : 'Start a new script and paste your words in.'}
                </p>
                {!query && (
                  <button className="btn btn--mint" onClick={newScript}>
                    <Icon name="plus" size={16} /> New script
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {show('editor') && (
          <section className="panel editor">
            {selected ? (
              <Editor
                key={selected.id}
                script={selected}
                folders={folders}
                narrow={narrow}
                onBack={() => setPane('scripts')}
                onChange={updateScript}
                onDelete={() => removeScript(selected)}
                onPlay={() => play(selected)}
                onSendToScreen={() => sendToScreen(selected)}
              />
            ) : (
              <div className="empty empty--editor">
                <Teli size={110} mood="calm" />
                <p className="empty__title">Pick a script, or start a fresh one.</p>
                <button className="btn btn--mint" onClick={newScript}>
                  <Icon name="plus" size={16} /> New script
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      {folderDialog && (
        <FolderDialog
          folder={folderDialog === 'new' ? undefined : folderDialog}
          onClose={() => setFolderDialog(null)}
          onSave={saveFolder}
          onDelete={removeFolder}
        />
      )}

      {confirm && (
        <Modal onClose={() => setConfirm(null)}>
          <h3 className="modal__title">{confirm.title}</h3>
          <p className="modal__body">{confirm.body}</p>
          <div className="modal__actions">
            <button className="btn btn--ghost" onClick={() => setConfirm(null)}>
              Keep it
            </button>
            <button
              className="btn btn--danger"
              onClick={() => {
                confirm.action()
                setConfirm(null)
              }}
            >
              Delete
            </button>
          </div>
        </Modal>
      )}

      {toast && <div className="toast">{toast}</div>}

      {playing && <Prompter script={playing} onExit={() => setPlaying(null)} />}

      {studio && (
        <IdeaStudio
          recentTitles={recentTitles}
          saveIdeas={saveIdeas}
          onClose={() => setStudio(false)}
          onRoll={(sc) => {
            setStudio(false)
            setSelectedId(sc.id)
            setPlaying(sc)
          }}
          onOpen={(sc) => {
            setStudio(false)
            setSelectedId(sc.id)
            setPane('editor')
          }}
        />
      )}

      {remote && (
        <Remote
          script={remote.script}
          placed={remote.placed}
          onReopen={() => sendToScreen(remote.script)}
          onClose={() => setRemote(null)}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------

function FolderChip(props: {
  emoji: string
  color: FolderColor | 'none'
  label: string
  count: number
  active: boolean
  onClick: () => void
  onEdit?: () => void
}) {
  return (
    <div className={`folder-chip c-${props.color} ${props.active ? 'is-active' : ''}`}>
      <button className="folder-chip__main" onClick={props.onClick}>
        <span className="folder-chip__emoji">{props.emoji}</span>
        <span className="folder-chip__label">{props.label}</span>
        <span className="folder-chip__count">{props.count}</span>
      </button>
      {props.onEdit && (
        <button className="folder-chip__edit" onClick={props.onEdit} aria-label={`Edit ${props.label}`} title="Edit folder">
          <Icon name="edit" size={15} />
        </button>
      )}
    </div>
  )
}

function Editor(props: {
  script: Script
  folders: Folder[]
  narrow: boolean
  onBack: () => void
  onChange: (patch: Partial<Script>, immediate?: boolean) => void
  onDelete: () => void
  onPlay: () => void
  onSendToScreen: () => void
}) {
  const { script: s } = props
  const words = countWords(s.body)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!s.body && !s.title) bodyRef.current?.focus()
    // only on mount of a new script
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText()
      if (text) props.onChange({ body: s.body ? `${s.body}\n\n${text}` : text }, true)
    } catch {
      bodyRef.current?.focus()
    }
  }

  return (
    <div className="editor__inner">
      <div className="editor__bar">
        {props.narrow && (
          <button className="icon-btn" onClick={props.onBack} aria-label="Back to scripts">
            <Icon name="back" />
          </button>
        )}
        <select
          className="select"
          value={s.folderId ?? ''}
          onChange={(e) => props.onChange({ folderId: e.target.value || null }, true)}
          aria-label="Folder"
        >
          <option value="">📥 Unfiled</option>
          {props.folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.emoji} {f.name}
            </option>
          ))}
        </select>
        <div className="spacer" />
        <button className="icon-btn" onClick={props.onDelete} aria-label="Delete script" title="Delete script">
          <Icon name="trash" />
        </button>
      </div>

      <input
        className="editor__title"
        value={s.title}
        placeholder="Name your script"
        onChange={(e) => props.onChange({ title: e.target.value })}
        aria-label="Script title"
      />

      <div className="editor__paper">
        <textarea
          ref={bodyRef}
          className="editor__body"
          value={s.body}
          placeholder="Paste or type your script here. Teli will scroll it for you."
          onChange={(e) => props.onChange({ body: e.target.value })}
          aria-label="Script text"
        />
        {!s.body && (
          <button className="paste-pill" onClick={pasteFromClipboard}>
            📋 Paste from clipboard
          </button>
        )}
      </div>

      {s.notes && (
        <details className="notes">
          <summary>🔎 Research notes</summary>
          <pre className="notes__body">{s.notes}</pre>
        </details>
      )}

      <div className="editor__foot">
        <div className="stats">
          <span className="stat">
            <b>{words}</b> words
          </span>
          <span className="stat">
            <b>~{readTime(words)}</b> to read
          </span>
        </div>
        <div className="foot-actions">
          <button
            className="btn btn--ghost screen-btn"
            onClick={props.onSendToScreen}
            disabled={!words}
            title="Show the script on a second screen, such as an Elgato Prompter, and control it from here"
          >
            <span className="screen-btn__icon">🖥️</span>
            <span className="screen-btn__text">
              <b>On my Prompter</b>
              <small>Second screen</small>
            </span>
          </button>
          <button className="play-btn" onClick={props.onPlay} disabled={!words}>
            <Icon name="play" size={22} />
            <span>Roll it</span>
          </button>
        </div>
      </div>
    </div>
  )
}

function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const fn = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  )
}

function FolderDialog(props: {
  folder?: Folder
  onClose: () => void
  onSave: (d: { name: string; color: FolderColor; emoji: string }, existing?: Folder) => void
  onDelete: (f: Folder) => void
}) {
  const [name, setName] = useState(props.folder?.name ?? '')
  const [color, setColor] = useState<FolderColor>(
    props.folder?.color ?? FOLDER_COLORS[Math.floor(Math.random() * FOLDER_COLORS.length)],
  )
  const [emoji, setEmoji] = useState(props.folder?.emoji ?? FOLDER_EMOJI[Math.floor(Math.random() * FOLDER_EMOJI.length)])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (name.trim()) props.onSave({ name: name.trim(), color, emoji }, props.folder)
  }

  return (
    <Modal onClose={props.onClose}>
      <form onSubmit={submit}>
        <div className="folder-preview">
          <span className={`folder-preview__badge c-${color}`}>{emoji}</span>
          <h3 className="modal__title">{props.folder ? 'Edit folder' : 'A new folder'}</h3>
        </div>
        <input
          className="input"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. YouTube intros"
          aria-label="Folder name"
          maxLength={40}
        />
        <div className="picker-label">Colour</div>
        <div className="swatches">
          {FOLDER_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              className={`swatch c-${c} ${c === color ? 'is-on' : ''}`}
              onClick={() => setColor(c)}
              aria-label={c}
              aria-pressed={c === color}
            />
          ))}
        </div>
        <div className="picker-label">Sticker</div>
        <div className="emojis">
          {FOLDER_EMOJI.map((em) => (
            <button
              type="button"
              key={em}
              className={`emoji ${em === emoji ? 'is-on' : ''}`}
              onClick={() => setEmoji(em)}
              aria-pressed={em === emoji}
            >
              {em}
            </button>
          ))}
        </div>
        <div className="modal__actions">
          {props.folder && (
            <button type="button" className="btn btn--ghost btn--danger-text" onClick={() => props.onDelete(props.folder!)}>
              <Icon name="trash" size={16} /> Delete
            </button>
          )}
          <div className="spacer" />
          <button type="button" className="btn btn--ghost" onClick={props.onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--mint" disabled={!name.trim()}>
            {props.folder ? 'Save' : 'Create'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
