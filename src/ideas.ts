// Client for POST /api/ideas: streams Claude's research (with vidIQ tool calls) and
// returns the finished ideas.

export interface IdeaSource {
  title: string
  channel?: string
  url?: string
  views?: string
  why?: string
}

export interface Idea {
  title: string
  whyNow?: string
  hook?: string
  script: string
  checkBeforeRecording?: string[]
  inspiredBy?: IdeaSource[]
}

export interface StudioPrefs {
  niche: string
  format: 'short' | 'long'
  count: number
  voice: string
  passcode: string
}

const PREFS_KEY = 'tele24.studio'

export const DEFAULT_PREFS: StudioPrefs = { niche: 'AI in general', format: 'short', count: 3, voice: '', passcode: '' }

export function loadPrefs(): StudioPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) return { ...DEFAULT_PREFS, ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_PREFS }
}

export function savePrefs(p: StudioPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p))
  } catch {
    /* ignore */
  }
}

const TOOL_LABELS: Record<string, string> = {
  vidiq_trending_videos: 'Checking what’s trending right now',
  vidiq_outliers: 'Hunting for outlier videos',
  vidiq_video_transcript: 'Reading a transcript to see why it worked',
  vidiq_keyword_research: 'Checking what people are searching for',
}

export function toolLabel(name: string) {
  return TOOL_LABELS[name] ?? `Using ${name.replace(/^vidiq_/, '').replace(/_/g, ' ')}`
}

export type Progress = { kind: 'tool'; name: string } | { kind: 'writing' } | { kind: 'thinking' }

export class StudioError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

export async function fetchIdeas(
  prefs: StudioPrefs,
  avoid: string[],
  onProgress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<Idea[]> {
  const res = await fetch('/api/ideas', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-tele24-passcode': prefs.passcode },
    body: JSON.stringify({ niche: prefs.niche, format: prefs.format, count: prefs.count, voice: prefs.voice, avoid }),
    signal,
  })

  const type = res.headers.get('content-type') ?? ''
  if (!res.ok || !type.includes('event-stream') || !res.body) {
    let code = 'http'
    let message = `Something went wrong (${res.status}).`
    try {
      const j = await res.json()
      code = j.error ?? code
      message = j.message ?? message
    } catch {
      /* keep generic */
    }
    throw new StudioError(code, message)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let text = ''
  let wroteOnce = false

  onProgress({ kind: 'thinking' })

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const chunk = buf.slice(0, idx)
      buf = buf.slice(idx + 2)
      const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'))
      if (!dataLine) continue
      let ev: any
      try {
        ev = JSON.parse(dataLine.slice(5).trim())
      } catch {
        continue
      }
      if (ev.type === 'content_block_start') {
        const b = ev.content_block
        if (b?.type === 'mcp_tool_use') onProgress({ kind: 'tool', name: b.name })
        if (b?.type === 'text') text += text ? '\n' : ''
      } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
        text += ev.delta.text
        if (!wroteOnce && text.includes('```json')) {
          wroteOnce = true
          onProgress({ kind: 'writing' })
        }
      } else if (ev.type === 'error') {
        throw new StudioError('upstream', ev.error?.message ?? 'Claude stopped with an error.')
      }
    }
  }

  return parseIdeas(text)
}

export function parseIdeas(text: string): Idea[] {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)]
  const raw = blocks.length ? blocks[blocks.length - 1][1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)
  let data: any
  try {
    data = JSON.parse(raw)
  } catch {
    throw new StudioError('parse', 'Claude finished, but the scripts came back in an unexpected shape. Please try again.')
  }
  const ideas: Idea[] = (data?.ideas ?? []).filter((i: any) => i && typeof i.script === 'string' && i.script.trim())
  if (!ideas.length) throw new StudioError('parse', 'No scripts came back this time. Please try again.')
  return ideas
}

/** Research notes kept alongside a saved script (shown in the editor, never on the prompter). */
export function ideaNotes(i: Idea): string {
  const lines: string[] = []
  if (i.whyNow) lines.push(`Why now: ${i.whyNow}`)
  if (i.inspiredBy?.length) {
    lines.push('', 'Inspired by:')
    for (const s of i.inspiredBy) {
      lines.push(`• ${s.title}${s.channel ? ` — ${s.channel}` : ''}${s.views ? ` (${s.views} views)` : ''}${s.url ? `\n  ${s.url}` : ''}${s.why ? `\n  ${s.why}` : ''}`)
    }
  }
  if (i.checkBeforeRecording?.length) {
    lines.push('', 'Check before recording:')
    for (const c of i.checkBeforeRecording) lines.push(`• ${c}`)
  }
  return lines.join('\n')
}
