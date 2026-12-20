import { useCallback, useEffect, useRef, useState } from 'react'
import type { Script } from '../db'
import { type Command, type Message, type Status, channel } from '../link'
import { formatClock, speedLabel } from '../speed'
import { Icon } from './Icon'
import { Teli } from './Teli'

/**
 * The main-screen remote for two-screen mode. The prompter itself runs in its own window
 * (on the Elgato Prompter or any second monitor), and this panel drives it.
 */
export function Remote({
  script,
  placed,
  onReopen,
  onClose,
}: {
  script: Script
  placed: string | null
  onReopen: () => void
  onClose: () => void
}) {
  const [status, setStatus] = useState<Status | null>(null)
  const [lost, setLost] = useState(false)
  const bc = useRef<BroadcastChannel | null>(null)
  const previewRef = useRef<HTMLDivElement>(null)

  const send = useCallback((cmd: Command) => {
    bc.current?.postMessage({ from: 'remote', cmd } satisfies Message)
  }, [])

  useEffect(() => {
    const ch = channel()
    bc.current = ch
    if (!ch) return
    ch.onmessage = (e: MessageEvent<Message>) => {
      const m = e.data
      if (m.from !== 'display') return
      if ('bye' in m) {
        setLost(true)
        setStatus(null)
      } else if (m.status.scriptId === script.id) {
        setLost(false)
        setStatus(m.status)
      }
    }
    // Ask the display window to report in (it may already be open).
    const ping = window.setInterval(() => send({ type: 'hello' }), 1000)
    send({ type: 'hello' })
    return () => {
      window.clearInterval(ping)
      ch.close()
      bc.current = null
    }
  }, [script.id, send])

  // Keep the preview in step with the prompter.
  useEffect(() => {
    const el = previewRef.current
    if (el && status) el.scrollTop = status.progress * (el.scrollHeight - el.clientHeight)
  }, [status])

  // Keyboard on the main screen drives the prompter, so focus never has to leave this window.
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, select, textarea')) return
      const map: Record<string, Command> = {
        ' ': { type: 'toggle' },
        Enter: { type: 'toggle' },
        k: { type: 'toggle' },
        ArrowUp: { type: 'speed', delta: 1 },
        ArrowDown: { type: 'speed', delta: -1 },
        ArrowLeft: { type: 'nudge', lines: -2 },
        PageUp: { type: 'nudge', lines: -2 },
        ArrowRight: { type: 'nudge', lines: 2 },
        PageDown: { type: 'nudge', lines: 2 },
        '+': { type: 'size', delta: 1 },
        '=': { type: 'size', delta: 1 },
        '-': { type: 'size', delta: -1 },
        r: { type: 'restart' },
        Home: { type: 'restart' },
      }
      const cmd = map[e.key]
      if (cmd) {
        e.preventDefault()
        send(cmd)
      } else if (e.key === 'm' && status) {
        send({ type: 'settings', patch: { mirror: !status.settings.mirror } })
      } else if (e.key === 'Escape') {
        stop()
      }
    }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [send, status])

  const stop = () => {
    send({ type: 'close' })
    onClose()
  }

  const seek = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    send({ type: 'seek', ratio: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) })
  }

  const s = status?.settings
  const label = s ? speedLabel(s.speed) : null
  const connected = !!status

  return (
    <div className="remote">
      <div className="remote__card">
        <header className="remote__head">
          <button className="icon-btn" onClick={stop} aria-label="Stop and close the prompter window" title="Close (Esc)">
            <Icon name="back" />
          </button>
          <div className="remote__titles">
            <div className="remote__kicker">
              <span className={`live-dot ${connected ? (status!.playing ? 'is-live' : 'is-on') : ''}`} />
              {connected
                ? status!.playing
                  ? 'Rolling on your Prompter'
                  : status!.ended
                    ? 'Finished. Nice take!'
                    : 'Connected to your Prompter'
                : lost
                  ? 'The prompter window was closed'
                  : 'Looking for the prompter window…'}
            </div>
            <h2 className="truncate">{script.title || 'Untitled script'}</h2>
          </div>
          <Teli size={52} mood={!connected ? 'sleepy' : status!.ended ? 'wrap' : status!.playing ? (label?.mood ?? 'happy') : 'calm'} />
        </header>

        {!connected && (
          <div className="remote__help">
            <p>
              {lost ? (
                'Open it again whenever you’re ready.'
              ) : placed ? (
                <>
                  Teli opened the prompter on <b>{placed}</b>. Click <b>Fill this screen</b> on it.
                </>
              ) : (
                <>
                  A prompter window should have opened. Drag it onto your Elgato Prompter (it shows up as a
                  second monitor), then click <b>Fill this screen</b>.
                </>
              )}
            </p>
            <p className="remote__small">
              Nothing opened? Your browser may have blocked the pop-up. Allow pop-ups for this site, then try again.
            </p>
            <button className="btn btn--mint" onClick={onReopen}>
              <Icon name="expand" size={16} /> Open prompter window
            </button>
          </div>
        )}

        <div className="remote__preview" ref={previewRef} aria-hidden="true">
          <div className="remote__preview-text">{script.body}</div>
        </div>

        <div className="remote__scrub" onPointerDown={seek} role="slider" aria-label="Position" aria-valuenow={Math.round((status?.progress ?? 0) * 100)}>
          <div className="remote__scrub-fill" style={{ transform: `scaleX(${status?.progress ?? 0})` }} />
        </div>
        <div className="remote__time">
          <span>{Math.round((status?.progress ?? 0) * 100)}% through</span>
          <span>{status ? `${formatClock(status.secondsLeft)} left` : '–'}</span>
        </div>

        <div className="remote__controls">
          <div className="dial">
            <button className="icon-btn icon-btn--lg" onClick={() => send({ type: 'speed', delta: -1 })} aria-label="Slower" disabled={!connected}>
              <Icon name="minus" />
            </button>
            <div className="dial__read">
              <span className="dial__emoji">{label?.emoji ?? '🛶'}</span>
              <b>{label?.name ?? 'Speed'}</b>
              <small>speed {s?.speed ?? '–'}</small>
            </div>
            <button className="icon-btn icon-btn--lg" onClick={() => send({ type: 'speed', delta: 1 })} aria-label="Faster" disabled={!connected}>
              <Icon name="plus" />
            </button>
          </div>

          <button
            className={`play-btn play-btn--round ${status?.playing ? 'is-on' : ''}`}
            onClick={() => send({ type: 'toggle' })}
            disabled={!connected}
            aria-label={status?.playing ? 'Pause' : 'Play'}
          >
            <Icon name={status?.playing ? 'pause' : 'play'} size={34} />
          </button>

          <div className="dial">
            <button className="icon-btn icon-btn--lg" onClick={() => send({ type: 'size', delta: -1 })} aria-label="Smaller text" disabled={!connected}>
              <span className="aa aa--sm">A</span>
            </button>
            <div className="dial__read">
              <span className="dial__emoji">🔤</span>
              <b>{s?.fontSize ?? '–'}px</b>
              <small>text size</small>
            </div>
            <button className="icon-btn icon-btn--lg" onClick={() => send({ type: 'size', delta: 1 })} aria-label="Bigger text" disabled={!connected}>
              <span className="aa aa--lg">A</span>
            </button>
          </div>
        </div>

        <div className="remote__tools">
          <button className="chip-btn" onClick={() => send({ type: 'nudge', lines: -3 })} disabled={!connected}>
            ⏪ Back a bit
          </button>
          <button className="chip-btn" onClick={() => send({ type: 'restart' })} disabled={!connected}>
            ⏮ From the top
          </button>
          <button
            className={`chip-btn ${s?.mirror ? 'is-on' : ''}`}
            onClick={() => s && send({ type: 'settings', patch: { mirror: !s.mirror } })}
            disabled={!connected}
            title="The Elgato Prompter flips the image for you, so leave this off for it"
          >
            🪞 Mirror {s?.mirror ? 'on' : 'off'}
          </button>
          <button className="chip-btn" onClick={() => s && send({ type: 'settings', patch: { guide: !s.guide } })} disabled={!connected}>
            📏 Reading line {s?.guide ? 'on' : 'off'}
          </button>
        </div>

        <p className="remote__keys">
          Your keyboard works from here too: <b>Space</b> play · <b>↑↓</b> speed · <b>+/−</b> size · <b>←→</b> jump ·{' '}
          <b>Esc</b> stop
        </p>
      </div>
    </div>
  )
}
