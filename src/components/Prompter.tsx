import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type PrompterSettings, type PrompterTheme, type Script, loadSettings, saveSettings } from '../db'
import { SPEED_MAX, SPEED_MIN, formatClock, pxPerSecond, speedLabel } from '../speed'
import { Icon } from './Icon'
import { Teli } from './Teli'
import { type Command, type Message, channel } from '../link'

const FONT_MIN = 24
const FONT_MAX = 160
const FONT_STEP = 6

const THEMES: { id: PrompterTheme; name: string }[] = [
  { id: 'mint', name: 'Mint' },
  { id: 'lagoon', name: 'Lagoon' },
  { id: 'night', name: 'Night' },
  { id: 'paper', name: 'Paper' },
]

const WRAP_LINES = ['That’s a wrap!', 'Nailed it.', 'Beautifully said.', 'And… cut!']

interface Props {
  script: Script
  onExit: () => void
  /** Display window in two-screen mode: controlled from the main window. */
  linked?: boolean
}

export function Prompter({ script, onExit, linked = false }: Props) {
  const [settings, setSettings] = useState<PrompterSettings>(loadSettings)
  const [playing, setPlaying] = useState(false)
  const [count, setCount] = useState<number | null>(null) // countdown value; 0 = "Action!"
  const [ended, setEnded] = useState(false)
  const [chrome, setChrome] = useState(true) // controls visible
  const [panel, setPanel] = useState(false) // settings panel open
  const [look, setLook] = useState(0)
  const [bump, setBump] = useState<string | null>(null) // little HUD bubble when speed/size changes
  const [wrapLine] = useState(() => WRAP_LINES[Math.floor(Math.random() * WRAP_LINES.length)])

  const stageRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const timeRef = useRef<HTMLSpanElement>(null)
  const pos = useRef(0)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const progressRef = useRef(0)
  const lastSent = useRef(0)
  const sendStatus = useRef<() => void>(() => {})
  const bc = useRef<BroadcastChannel | null>(null)

  const update = useCallback((patch: Partial<PrompterSettings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch }
      saveSettings(next)
      return next
    })
  }, [])

  const bumpTimer = useRef(0)
  const say = useCallback((msg: string) => {
    setBump(msg)
    window.clearTimeout(bumpTimer.current)
    bumpTimer.current = window.setTimeout(() => setBump(null), 1100)
  }, [])

  // ---- progress display, written straight to the DOM to keep scrolling smooth ----
  const paint = useCallback(() => {
    const el = stageRef.current
    if (!el) return
    const max = Math.max(1, el.scrollHeight - el.clientHeight)
    const p = Math.min(1, el.scrollTop / max)
    if (barRef.current) barRef.current.style.transform = `scaleX(${p})`
    if (timeRef.current) {
      const s = settingsRef.current
      const left = (max - el.scrollTop) / pxPerSecond(s.speed, s.fontSize)
      timeRef.current.textContent = `${formatClock(left)} left`
    }
    progressRef.current = p
    if (linked) {
      const now = performance.now()
      if (now - lastSent.current > 150) {
        lastSent.current = now
        sendStatus.current()
      }
    }
  }, [linked])

  // ---- the scroll loop ----
  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    let lookTick = 0
    const tick = (t: number) => {
      const el = stageRef.current
      if (!el) return
      const dt = Math.min(0.1, (t - last) / 1000)
      last = t
      const s = settingsRef.current
      pos.current += pxPerSecond(s.speed, s.fontSize) * dt
      const max = el.scrollHeight - el.clientHeight
      if (pos.current >= max) {
        pos.current = max
        el.scrollTop = max
        paint()
        setPlaying(false)
        setEnded(true)
        return
      }
      el.scrollTop = pos.current
      paint()
      if (t - lookTick > 400) {
        lookTick = t
        setLook(max > 0 ? pos.current / max : 0)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, paint])

  // Manual scrolling (wheel, touch drag, scrollbar) moves the reading position.
  const onScroll = () => {
    const el = stageRef.current
    if (!el) return
    if (Math.abs(el.scrollTop - pos.current) > 2) {
      pos.current = el.scrollTop
      if (ended && el.scrollTop < el.scrollHeight - el.clientHeight - 4) setEnded(false)
    }
    paint()
  }

  // Keep your place when text size, spacing or width changes.
  const ratio = useRef(0)
  const captureRatio = () => {
    const el = stageRef.current
    if (el) ratio.current = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)
  }
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const max = el.scrollHeight - el.clientHeight
    pos.current = ratio.current * max
    el.scrollTop = pos.current
    paint()
  }, [settings.fontSize, settings.lineHeight, settings.width, settings.guidePosition, paint])

  // ---- countdown ----
  useEffect(() => {
    if (count === null) return
    if (count < 0) {
      setCount(null)
      setPlaying(true)
      return
    }
    const t = window.setTimeout(() => setCount(count - 1), count === 0 ? 650 : 850)
    return () => window.clearTimeout(t)
  }, [count])

  const start = useCallback(() => {
    setEnded(false)
    setPanel(false)
    if (settingsRef.current.countdown > 0 && pos.current < 4) setCount(settingsRef.current.countdown)
    else setPlaying(true)
  }, [])

  const toggle = useCallback(() => {
    if (count !== null) {
      setCount(null)
      return
    }
    if (playing) setPlaying(false)
    else if (ended) restart(true)
    else start()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, ended, count, start])

  const restart = (autoplay = false) => {
    const el = stageRef.current
    setPlaying(false)
    setEnded(false)
    pos.current = 0
    if (el) el.scrollTo({ top: 0, behavior: 'smooth' })
    setLook(0)
    if (autoplay) window.setTimeout(start, 350)
  }

  const nudge = (lines: number) => {
    const el = stageRef.current
    if (!el) return
    const s = settingsRef.current
    pos.current = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, pos.current + lines * s.fontSize * s.lineHeight))
    el.scrollTop = pos.current
    paint()
  }

  const changeSpeed = useCallback(
    (d: number) => {
      const next = Math.max(SPEED_MIN, Math.min(SPEED_MAX, settingsRef.current.speed + d))
      update({ speed: next })
      const l = speedLabel(next)
      say(`${l.emoji} ${l.name} · ${next}`)
    },
    [update, say],
  )

  const changeSize = useCallback(
    (d: number) => {
      captureRatio()
      const next = Math.max(FONT_MIN, Math.min(FONT_MAX, settingsRef.current.fontSize + d * FONT_STEP))
      update({ fontSize: next })
      say(`Aa ${next}px`)
    },
    [update, say],
  )

  const fsSupported = typeof document !== 'undefined' && !!document.documentElement.requestFullscreen
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else document.documentElement.requestFullscreen().catch(() => {})
  }

  const exit = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    if (linked) window.close()
    onExit()
  }, [onExit, linked])

  // ---- keyboard (also works with most Bluetooth presentation remotes) ----
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, select, textarea')) return
      switch (e.key) {
        case ' ':
        case 'k':
        case 'Enter':
          e.preventDefault()
          toggle()
          break
        case 'ArrowUp':
          e.preventDefault()
          changeSpeed(1)
          break
        case 'ArrowDown':
          e.preventDefault()
          changeSpeed(-1)
          break
        case 'ArrowLeft':
        case 'PageUp':
          e.preventDefault()
          nudge(-2)
          break
        case 'ArrowRight':
        case 'PageDown':
          e.preventDefault()
          nudge(2)
          break
        case '+':
        case '=':
          changeSize(1)
          break
        case '-':
        case '_':
          changeSize(-1)
          break
        case 'm':
          update({ mirror: !settingsRef.current.mirror })
          break
        case 'f':
          toggleFullscreen()
          break
        case 'Home':
        case 'r':
          restart()
          break
        case 'Escape':
          if (panel) setPanel(false)
          else if (!document.fullscreenElement) exit()
          break
      }
      wake()
    }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toggle, changeSpeed, changeSize, panel, exit, update])

  // ---- auto-hide the controls while rolling ----
  const hideTimer = useRef<number>(0)
  const wake = useCallback(() => {
    setChrome(true)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => {
      if (!panelRef.current) setChrome(false)
    }, 2600)
  }, [])
  const panelRef = useRef(panel)
  panelRef.current = panel
  useEffect(() => {
    if (playing) wake()
    else {
      window.clearTimeout(hideTimer.current)
      setChrome(true)
    }
  }, [playing, wake])

  // ---- keep the screen awake ----
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    const get = async () => {
      try {
        lock = (await navigator.wakeLock?.request('screen')) ?? null
      } catch {
        /* not supported or refused */
      }
    }
    get()
    const onVis = () => document.visibilityState === 'visible' && get()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      lock?.release().catch(() => {})
    }
  }, [])

  // Lock page scroll behind the prompter.
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    paint()
    return () => {
      document.body.style.overflow = prev
    }
  }, [paint])

  // Tap (not drag) on the text toggles play.
  const down = useRef<{ x: number; y: number; t: number } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    down.current = { x: e.clientX, y: e.clientY, t: Date.now() }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current
    down.current = null
    if (!d) return
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8 && Date.now() - d.t < 350) {
      if (panel) setPanel(false)
      else toggle()
    }
  }

  // ---- two-screen link ----
  const [isFull, setIsFull] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const fn = () => setIsFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', fn)
    return () => document.removeEventListener('fullscreenchange', fn)
  }, [])

  const handlers = useRef<(c: Command) => void>(() => {})
  handlers.current = (c: Command) => {
    switch (c.type) {
      case 'toggle':
        toggle()
        break
      case 'play':
        if (!playing && count === null) (ended ? restart(true) : start())
        break
      case 'pause':
        setCount(null)
        setPlaying(false)
        break
      case 'restart':
        restart()
        break
      case 'speed':
        changeSpeed(c.delta)
        break
      case 'size':
        changeSize(c.delta)
        break
      case 'nudge':
        nudge(c.lines)
        break
      case 'seek': {
        const el = stageRef.current
        if (el) {
          pos.current = c.ratio * (el.scrollHeight - el.clientHeight)
          el.scrollTop = pos.current
          setEnded(false)
          paint()
        }
        break
      }
      case 'settings':
        if (c.patch.fontSize || c.patch.lineHeight || c.patch.width || c.patch.guidePosition) captureRatio()
        update(c.patch)
        break
      case 'close':
        window.close()
        break
      case 'hello':
        sendStatus.current()
        break
    }
  }

  sendStatus.current = () => {
    const el = stageRef.current
    const s = settingsRef.current
    const left = el ? (el.scrollHeight - el.clientHeight - el.scrollTop) / pxPerSecond(s.speed, s.fontSize) : 0
    const msg: Message = {
      from: 'display',
      status: {
        scriptId: script.id,
        playing,
        ended,
        count,
        progress: progressRef.current,
        secondsLeft: Math.max(0, left),
        settings: s,
      },
    }
    bc.current?.postMessage(msg)
  }

  useEffect(() => {
    if (!linked) return
    const ch = channel()
    bc.current = ch
    if (!ch) return
    ch.onmessage = (e: MessageEvent<Message>) => {
      if (e.data.from === 'remote') handlers.current(e.data.cmd)
    }
    const bye = () => ch.postMessage({ from: 'display', bye: true } satisfies Message)
    window.addEventListener('pagehide', bye)
    sendStatus.current()
    return () => {
      bye()
      window.removeEventListener('pagehide', bye)
      ch.close()
      bc.current = null
    }
  }, [linked])

  useEffect(() => {
    if (linked) sendStatus.current()
  }, [linked, playing, ended, count, settings])

  const label = speedLabel(settings.speed)
  const mood = ended ? 'wrap' : playing ? label.mood : 'calm'
  const flip = `scale(${settings.mirror ? -1 : 1}, ${settings.flipVertical ? -1 : 1})`

  return (
    <div
      className={`prompter theme-${settings.theme} ${chrome ? '' : 'is-quiet'} ${playing ? 'is-playing' : ''} ${linked ? 'is-linked' : ''} ${ended ? 'is-ended' : ''}`}
      onPointerMove={wake}
    >
      <div className="prompter__progress">
        <div ref={barRef} className="prompter__progress-fill" />
      </div>

      <div className="prompter__frame" style={{ transform: flip }}>
        <div
          ref={stageRef}
          className="stage"
          onScroll={onScroll}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onWheel={() => captureRatio()}
        >
          <div
            className="stage__text"
            style={{
              fontSize: settings.fontSize,
              lineHeight: settings.lineHeight,
              width: `${settings.width}%`,
              textAlign: settings.align,
              paddingTop: `${settings.guidePosition}vh`,
              paddingBottom: `${100 - settings.guidePosition}vh`,
            }}
          >
            {script.title && <div className="stage__title">{script.title}</div>}
            {script.body}
          </div>
        </div>
        {settings.guide && (
          <div
            className="guide"
            style={{ top: `${settings.guidePosition}vh`, height: settings.fontSize * settings.lineHeight }}
          >
            <span className="guide__arrow guide__arrow--l" />
            <span className="guide__arrow guide__arrow--r" />
          </div>
        )}
      </div>

      <div className="prompter__fade prompter__fade--top" />
      <div className="prompter__fade prompter__fade--bottom" />

      {settings.mascot && (
        <div className={`prompter__teli ${playing ? 'is-reading' : ''}`}>
          <Teli size={66} mood={mood} look={look} title="Teli" />
          {!playing && !ended && count === null && <span className="teli-bubble">{linked ? 'Waiting for your cue' : 'Tap to roll'}</span>}
        </div>
      )}

      {bump && <div className="bump">{bump}</div>}

      {linked && !isFull && fsSupported && !playing && (
        <button className="fill-screen" onClick={toggleFullscreen} onPointerDown={(e) => e.stopPropagation()}>
          <Icon name="expand" size={20} />
          <span>
            <b>Fill this screen</b>
            <small>Click here once the window is on your Prompter</small>
          </span>
        </button>
      )}

      {count !== null && (
        <div className="countdown" aria-live="assertive">
          <div key={count} className={`countdown__num ${count === 0 ? 'is-action' : ''}`}>
            {count === 0 ? 'Action!' : count}
          </div>
        </div>
      )}

      {ended && (
        <div className="wrap">
          <Confetti />
          <div className="wrap__card">
            <Teli size={110} mood="wrap" />
            <h2>{wrapLine}</h2>
            <p>You made it to the end of “{script.title || 'Untitled script'}”.</p>
            <div className="wrap__actions">
              <button className="btn btn--ghost" onClick={exit}>
                <Icon name="back" size={16} /> Scripts
              </button>
              <button className="btn btn--mint" onClick={() => restart(true)}>
                <Icon name="restart" size={16} /> One more take
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---- top bar ---- */}
      <div className="prompter__top">
        <button className="p-btn" onClick={exit} aria-label="Back to scripts" title="Back (Esc)">
          <Icon name="back" />
        </button>
        <div className="prompter__name truncate">{script.title || 'Untitled script'}</div>
        <span ref={timeRef} className="prompter__time" />
      </div>

      {/* ---- control dock ---- */}
      <div className="dock" onPointerDown={(e) => e.stopPropagation()}>
        <div className="dock__group" aria-label="Speed">
          <button className="p-btn" onClick={() => changeSpeed(-1)} aria-label="Slower" title="Slower (↓)">
            <Icon name="minus" />
          </button>
          <div className="dock__readout">
            <span className="dock__emoji">{label.emoji}</span>
            <span className="dock__value">
              <b>{label.name}</b>
              <small>speed {settings.speed}</small>
            </span>
          </div>
          <button className="p-btn" onClick={() => changeSpeed(1)} aria-label="Faster" title="Faster (↑)">
            <Icon name="plus" />
          </button>
        </div>

        <button
          className={`p-play ${playing ? 'is-on' : ''}`}
          onClick={toggle}
          aria-label={playing ? 'Pause' : 'Play'}
          title="Play / pause (Space)"
        >
          <Icon name={playing ? 'pause' : 'play'} size={30} />
        </button>

        <div className="dock__group" aria-label="Text size">
          <button className="p-btn" onClick={() => changeSize(-1)} aria-label="Smaller text" title="Smaller (−)">
            <span className="aa aa--sm">A</span>
          </button>
          <div className="dock__readout">
            <span className="dock__value">
              <b>{settings.fontSize}</b>
              <small>text size</small>
            </span>
          </div>
          <button className="p-btn" onClick={() => changeSize(1)} aria-label="Bigger text" title="Bigger (+)">
            <span className="aa aa--lg">A</span>
          </button>
        </div>

        <div className="dock__group dock__group--tools">
          <button
            className={`p-btn ${settings.mirror ? 'is-on' : ''}`}
            onClick={() => update({ mirror: !settings.mirror })}
            aria-pressed={settings.mirror}
            aria-label="Mirror text"
            title="Mirror for teleprompter glass (M)"
          >
            <Icon name="mirror" />
          </button>
          <button className="p-btn" onClick={() => restart()} aria-label="Back to the top" title="Back to the top (R)">
            <Icon name="restart" />
          </button>
          {fsSupported && (
            <button className="p-btn" onClick={toggleFullscreen} aria-label="Full screen" title="Full screen (F)">
              <Icon name="expand" />
            </button>
          )}
          <button
            className={`p-btn ${panel ? 'is-on' : ''}`}
            onClick={() => setPanel((p) => !p)}
            aria-label="Prompter settings"
            aria-expanded={panel}
          >
            <Icon name="settings" />
          </button>
        </div>
      </div>

      {panel && (
        <div className="p-panel" onPointerDown={(e) => e.stopPropagation()}>
          <div className="p-panel__head">
            <h3>Make it yours</h3>
            <button className="p-btn p-btn--sm" onClick={() => setPanel(false)} aria-label="Close settings">
              <Icon name="close" size={16} />
            </button>
          </div>

          <div className="p-field">
            <span className="p-field__label">Theme</span>
            <div className="themes">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  className={`theme-pick theme-pick--${t.id} ${settings.theme === t.id ? 'is-on' : ''}`}
                  onClick={() => update({ theme: t.id })}
                  aria-pressed={settings.theme === t.id}
                >
                  <span className="theme-pick__swatch">Aa</span>
                  {t.name}
                </button>
              ))}
            </div>
          </div>

          <Slider
            label="Line spacing"
            min={1.1}
            max={2.2}
            step={0.05}
            value={settings.lineHeight}
            show={settings.lineHeight.toFixed(2)}
            onChange={(v) => {
              captureRatio()
              update({ lineHeight: v })
            }}
          />
          <Slider
            label="Text width"
            min={40}
            max={100}
            step={5}
            value={settings.width}
            show={`${settings.width}%`}
            onChange={(v) => {
              captureRatio()
              update({ width: v })
            }}
          />
          <Slider
            label="Reading line height"
            min={10}
            max={60}
            step={5}
            value={settings.guidePosition}
            show={`${settings.guidePosition}%`}
            onChange={(v) => {
              captureRatio()
              update({ guidePosition: v })
            }}
          />

          <div className="p-field">
            <span className="p-field__label">Countdown</span>
            <div className="seg">
              {[0, 3, 5].map((n) => (
                <button key={n} className={settings.countdown === n ? 'is-on' : ''} onClick={() => update({ countdown: n })}>
                  {n === 0 ? 'Off' : `${n} sec`}
                </button>
              ))}
            </div>
          </div>

          <div className="p-field">
            <span className="p-field__label">Alignment</span>
            <div className="seg">
              <button className={settings.align === 'left' ? 'is-on' : ''} onClick={() => update({ align: 'left' })}>
                Left
              </button>
              <button className={settings.align === 'center' ? 'is-on' : ''} onClick={() => update({ align: 'center' })}>
                Centre
              </button>
            </div>
          </div>

          <Toggle label="Reading line" on={settings.guide} onChange={(v) => update({ guide: v })} />
          <Toggle label="Flip upside down" on={settings.flipVertical} onChange={(v) => update({ flipVertical: v })} />
          <Toggle label="Show Teli" on={settings.mascot} onChange={(v) => update({ mascot: v })} />

          <p className="p-panel__keys">
            <b>Keys:</b> Space play · ↑↓ speed · +/− size · ←→ jump · M mirror · R top · Esc back
          </p>
        </div>
      )}
    </div>
  )
}

function Slider(props: {
  label: string
  min: number
  max: number
  step: number
  value: number
  show: string
  onChange: (v: number) => void
}) {
  return (
    <label className="p-field">
      <span className="p-field__label">
        {props.label} <em>{props.show}</em>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  )
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className="p-toggle" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span>{label}</span>
      <span className={`switch ${on ? 'is-on' : ''}`}>
        <span />
      </span>
    </button>
  )
}

function Confetti() {
  const pieces = useRef(
    Array.from({ length: 46 }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 0.6,
      dur: 2.4 + Math.random() * 1.8,
      rot: Math.random() * 360,
      c: ['mint', 'peach', 'butter', 'sky', 'lilac', 'blush'][i % 6],
      shape: i % 3,
    })),
  ).current
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <span
          key={i}
          className={`confetti__bit c-${p.c} s-${p.shape}`}
          style={{
            left: `${p.left}%`,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.dur}s`,
            ['--r' as string]: `${p.rot}deg`,
          }}
        />
      ))}
    </div>
  )
}
