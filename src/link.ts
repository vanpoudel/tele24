// Two-screen mode: the main window acts as a remote, and a second window shows the
// prompter (for example on an Elgato Prompter, which the computer sees as a second monitor).
// The windows talk over a BroadcastChannel. Both are on the same origin, so they share storage.

import type { PrompterSettings } from './db'

export type Command =
  | { type: 'toggle' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'restart' }
  | { type: 'speed'; delta: number }
  | { type: 'size'; delta: number }
  | { type: 'nudge'; lines: number }
  | { type: 'seek'; ratio: number }
  | { type: 'settings'; patch: Partial<PrompterSettings> }
  | { type: 'close' }
  | { type: 'hello' }

export interface Status {
  scriptId: string
  playing: boolean
  ended: boolean
  count: number | null
  progress: number
  secondsLeft: number
  settings: PrompterSettings
}

export type Message = { from: 'remote'; cmd: Command } | { from: 'display'; status: Status } | { from: 'display'; bye: true }

export function channel() {
  return typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('tele24-link') : null
}

declare global {
  interface Window {
    getScreenDetails?: () => Promise<{
      currentScreen: ScreenDetailed
      screens: ScreenDetailed[]
    }>
  }
  interface ScreenDetailed extends Screen {
    availLeft: number
    availTop: number
    left: number
    top: number
    isPrimary: boolean
    label: string
  }
}

/**
 * Opens the prompter in its own window. Where the browser allows it (Chrome and Edge, with
 * window management permission), the window is placed straight onto the second screen,
 * preferring one that looks like an Elgato Prompter.
 */
export async function openDisplayWindow(scriptId: string): Promise<{ win: Window | null; placed: string | null }> {
  let features = 'popup,width=1024,height=600'
  let placed: string | null = null
  try {
    if (window.getScreenDetails) {
      const sd = await window.getScreenDetails()
      const others = sd.screens.filter((s) => s !== sd.currentScreen)
      const target =
        others.find((s) => /elgato|prompter/i.test(s.label)) ||
        others.find((s) => (s.width === 1024 && s.height === 600) || (s.width === 1920 && s.height === 1080)) ||
        others[0]
      if (target) {
        features = `popup,left=${target.availLeft},top=${target.availTop},width=${target.availWidth},height=${target.availHeight}`
        placed = target.label || `${target.width}×${target.height} screen`
      }
    }
  } catch {
    /* permission refused or not supported: open a normal window the user can drag across */
  }
  const win = window.open(`${location.pathname}#display/${scriptId}`, 'tele24-display', features)
  return { win, placed }
}
