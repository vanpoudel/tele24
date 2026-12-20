import { useEffect, useRef, useState } from 'react'
import type { Script } from '../db'
import { type Idea, type Progress, type StudioPrefs, StudioError, fetchIdeas, loadPrefs, savePrefs, toolLabel } from '../ideas'
import { countWords, readTime } from '../speed'
import { Icon } from './Icon'
import { Teli } from './Teli'

type Phase = 'setup' | 'running' | 'done' | 'error'

interface Step {
  id: number
  label: string
  done: boolean
}

const WAIT_LINES = [
  'Teli is scrolling through what’s hot so you don’t have to.',
  'Comparing views to each channel’s usual numbers…',
  'Looking for the hook behind the hype.',
  'Turning the best angles into words you can say.',
]

export function IdeaStudio(props: {
  recentTitles: string[]
  saveIdeas: (ideas: Idea[]) => Promise<Script[]>
  onRoll: (s: Script) => void
  onOpen: (s: Script) => void
  onClose: () => void
}) {
  const [prefs, setPrefs] = useState<StudioPrefs>(loadPrefs)
  const [phase, setPhase] = useState<Phase>('setup')
  const [steps, setSteps] = useState<Step[]>([])
  const [error, setError] = useState<StudioError | null>(null)
  const [saved, setSaved] = useState<{ idea: Idea; script: Script }[]>([])
  const [waitLine, setWaitLine] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const abort = useRef<AbortController | null>(null)
  const stepId = useRef(0)

  const set = (patch: Partial<StudioPrefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch }
      savePrefs(next)
      return next
    })

  useEffect(() => {
    if (phase !== 'running') return
    const t0 = Date.now()
    const a = window.setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000)
    const b = window.setInterval(() => setWaitLine((i) => (i + 1) % WAIT_LINES.length), 4200)
    return () => {
      window.clearInterval(a)
      window.clearInterval(b)
    }
  }, [phase])

  useEffect(() => {
    const fn = (e: KeyboardEvent) => e.key === 'Escape' && phase !== 'running' && props.onClose()
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [phase, props])

  useEffect(() => () => abort.current?.abort(), [])

  const push = (label: string) =>
    setSteps((s) => [...s.map((x) => ({ ...x, done: true })), { id: ++stepId.current, label, done: false }])

  async function run() {
    if (!prefs.passcode.trim()) {
      setError(new StudioError('bad_passcode', 'Enter your Tele24 passcode first.'))
      setPhase('error')
      return
    }
    setPhase('running')
    setSteps([{ id: ++stepId.current, label: 'Connecting to Claude and vidIQ', done: false }])
    setError(null)
    setElapsed(0)
    abort.current = new AbortController()
    const onProgress = (p: Progress) => {
      if (p.kind === 'thinking') push('Planning the research')
      else if (p.kind === 'tool') push(toolLabel(p.name))
      else push('Writing your scripts')
    }
    try {
      const ideas = await fetchIdeas(prefs, props.recentTitles, onProgress, abort.current.signal)
      setSteps((s) => s.map((x) => ({ ...x, done: true })))
      const scripts = await props.saveIdeas(ideas)
      setSaved(ideas.map((idea, i) => ({ idea, script: scripts[i] })))
      setPhase('done')
    } catch (e) {
      if ((e as Error).name === 'AbortError') {
        setPhase('setup')
        return
      }
      setError(e instanceof StudioError ? e : new StudioError('network', (e as Error).message || 'Network problem. Please try again.'))
      setPhase('error')
    }
  }

  const needsPasscode = !prefs.passcode || error?.code === 'bad_passcode'

  return (
    <div className="studio-backdrop" onMouseDown={(e) => e.target === e.currentTarget && phase !== 'running' && props.onClose()}>
      <div className="studio" role="dialog" aria-modal="true" aria-label="Today's ideas">
        <header className="studio__head">
          <div className="studio__badge">✨</div>
          <div className="studio__titles">
            <h2>Today’s ideas</h2>
            <p>Teli checks what’s going viral on YouTube, then writes fresh scripts for you.</p>
          </div>
          {phase !== 'running' && (
            <button className="icon-btn" onClick={props.onClose} aria-label="Close">
              <Icon name="close" />
            </button>
          )}
        </header>

        {(phase === 'setup' || phase === 'error') && (
          <div className="studio__body">
            {phase === 'error' && error && (
              <div className={`studio__alert ${error.code === 'not_configured' ? 'is-setup' : ''}`}>
                <b>{error.code === 'not_configured' ? 'Almost there' : 'That didn’t work'}</b>
                <span>{error.message}</span>
              </div>
            )}

            <label className="field">
              <span className="field__label">Niche</span>
              <input className="input" value={prefs.niche} onChange={(e) => set({ niche: e.target.value })} placeholder="e.g. AI in general" />
            </label>

            <div className="field-row">
              <div className="field">
                <span className="field__label">Format</span>
                <div className="seg seg--light">
                  <button className={prefs.format === 'short' ? 'is-on' : ''} onClick={() => set({ format: 'short' })}>
                    📱 Short · 30–60s
                  </button>
                  <button className={prefs.format === 'long' ? 'is-on' : ''} onClick={() => set({ format: 'long' })}>
                    🎥 Long · 5–8 min
                  </button>
                </div>
              </div>
              <div className="field">
                <span className="field__label">Scripts</span>
                <div className="stepper">
                  <button onClick={() => set({ count: Math.max(1, prefs.count - 1) })} aria-label="Fewer">
                    <Icon name="minus" size={16} />
                  </button>
                  <b>{prefs.count}</b>
                  <button onClick={() => set({ count: Math.min(5, prefs.count + 1) })} aria-label="More">
                    <Icon name="plus" size={16} />
                  </button>
                </div>
              </div>
            </div>

            <label className="field">
              <span className="field__label">
                About you <em>optional</em>
              </span>
              <textarea
                className="input input--area"
                value={prefs.voice}
                onChange={(e) => set({ voice: e.target.value })}
                placeholder="Who you are, who you talk to, how you sound. e.g. Melbourne web designer, friendly and practical, explains AI for small business owners."
                rows={3}
              />
            </label>

            {needsPasscode && (
              <label className="field">
                <span className="field__label">Tele24 passcode</span>
                <input
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  value={prefs.passcode}
                  onChange={(e) => set({ passcode: e.target.value })}
                  placeholder="The passcode Claude gave you"
                />
              </label>
            )}

            <div className="studio__foot">
              <span className="studio__note">Uses your vidIQ credits and Claude API.</span>
              <button className="play-btn studio__go" onClick={run}>
                ✨ <span>{phase === 'error' ? 'Try again' : 'Find today’s ideas'}</span>
              </button>
            </div>
            {!needsPasscode && (
              <button className="link-btn" onClick={() => set({ passcode: '' })}>
                Change passcode
              </button>
            )}
          </div>
        )}

        {phase === 'running' && (
          <div className="studio__body studio__running">
            <div className="studio__teli">
              <Teli size={96} mood="wow" />
              <p className="studio__wait">{WAIT_LINES[waitLine]}</p>
            </div>
            <ol className="steps">
              {steps.map((s) => (
                <li key={s.id} className={s.done ? 'is-done' : 'is-live'}>
                  <span className="steps__dot">{s.done ? '✓' : ''}</span>
                  {s.label}
                </li>
              ))}
            </ol>
            <div className="studio__foot">
              <span className="studio__note">
                {elapsed}s · usually takes a minute or two
              </span>
              <button className="btn btn--ghost" onClick={() => abort.current?.abort()}>
                Stop
              </button>
            </div>
          </div>
        )}

        {phase === 'done' && (
          <div className="studio__body">
            <p className="studio__saved">
              🌟 Saved {saved.length} script{saved.length === 1 ? '' : 's'} to your <b>Daily ideas</b> folder.
            </p>
            <ul className="idea-list">
              {saved.map(({ idea, script }) => {
                const words = countWords(idea.script)
                return (
                  <li key={script.id} className="idea">
                    <div className="idea__top">
                      <h3>{idea.title}</h3>
                      <span className="idea__meta">
                        {words} words · ~{readTime(words)}
                      </span>
                    </div>
                    {idea.whyNow && <p className="idea__why">{idea.whyNow}</p>}
                    {idea.hook && <blockquote className="idea__hook">{idea.hook}</blockquote>}
                    {!!idea.inspiredBy?.length && (
                      <div className="idea__sources">
                        <span>Inspired by</span>
                        {idea.inspiredBy.slice(0, 3).map((s, j) =>
                          s.url ? (
                            <a key={j} href={s.url} target="_blank" rel="noreferrer" title={s.why}>
                              ▶ {s.title}
                              {s.views ? ` · ${s.views}` : ''}
                            </a>
                          ) : (
                            <span key={j} className="idea__source">
                              ▶ {s.title}
                            </span>
                          ),
                        )}
                      </div>
                    )}
                    {!!idea.checkBeforeRecording?.length && (
                      <div className="idea__check">
                        <b>Check before recording</b>
                        <ul>
                          {idea.checkBeforeRecording.map((c, j) => (
                            <li key={j}>{c}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="idea__actions">
                      <button className="btn btn--ghost btn--sm" onClick={() => props.onOpen(script)}>
                        <Icon name="edit" size={15} /> Edit first
                      </button>
                      <button className="btn btn--mint btn--sm" onClick={() => props.onRoll(script)}>
                        <Icon name="play" size={15} /> Roll it
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
            <div className="studio__foot">
              <span className="studio__note">Want a different batch?</span>
              <button className="btn btn--ghost" onClick={() => setPhase('setup')}>
                <Icon name="restart" size={16} /> Find more
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
