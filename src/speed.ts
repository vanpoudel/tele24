import type { Mood } from './components/Teli'

export const SPEED_MIN = 1
export const SPEED_MAX = 12

export interface SpeedLabel {
  name: string
  emoji: string
  mood: Mood
}

const LABELS: SpeedLabel[] = [
  { name: 'Snail', emoji: '🐌', mood: 'sleepy' },
  { name: 'Stroll', emoji: '🚶', mood: 'calm' },
  { name: 'Cruise', emoji: '🛶', mood: 'calm' },
  { name: 'Breeze', emoji: '🍃', mood: 'happy' },
  { name: 'Zoom', emoji: '🛼', mood: 'happy' },
  { name: 'Rocket', emoji: '🚀', mood: 'wow' },
]

export function speedLabel(speed: number): SpeedLabel {
  const i = Math.min(LABELS.length - 1, Math.floor((speed - 1) / 2))
  return LABELS[i]
}

/** Scroll rate in px per second. Scales with font size so lines-per-second stays steady. */
export function pxPerSecond(speed: number, fontSize: number) {
  return speed * 9 * (fontSize / 56)
}

export function countWords(text: string) {
  const m = text.trim().match(/\S+/g)
  return m ? m.length : 0
}

/** Rough read time at a natural speaking pace (~140 words per minute). */
export function readTime(words: number) {
  const secs = Math.round((words / 140) * 60)
  if (secs < 60) return `${Math.max(secs, words ? 5 : 0)} sec`
  const m = Math.floor(secs / 60)
  const s = secs % 60
  return s >= 30 ? `${m}½ min` : `${m} min`
}

export function formatClock(totalSecs: number) {
  const s = Math.max(0, Math.round(totalSecs))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}
