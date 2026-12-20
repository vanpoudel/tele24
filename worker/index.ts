// Tele24 backend (Cloudflare Worker).
// Serves the static app, plus one private endpoint: POST /api/ideas.
// That endpoint asks Claude (Anthropic Messages API) to research what is going viral
// through vidIQ's MCP server, then write original scripts. The response is streamed
// straight back to the browser so the user can watch progress.
//
// Secrets (set in Cloudflare, never in code):
//   ANTHROPIC_API_KEY  — from console.anthropic.com
//   VIDIQ_API_KEY      — from app.vidiq.com → Account Settings → MCP
//   APP_PASSCODE       — shared passcode the app sends, so nobody else can spend your credits
// Optional variable:
//   CLAUDE_MODEL       — defaults to claude-sonnet-5-5

interface Env {
  ASSETS: { fetch: (req: Request) => Promise<Response> }
  ANTHROPIC_API_KEY?: string
  VIDIQ_API_KEY?: string
  APP_PASSCODE?: string
  CLAUDE_MODEL?: string
}

interface IdeasRequest {
  niche?: string
  format?: 'short' | 'long'
  count?: number
  voice?: string
  avoid?: string[]
}

const VIDIQ_MCP_URL = 'https://mcp.vidiq.com/mcp'

// Only the read-only research tools are switched on, which keeps vidIQ credit use small.
const VIDIQ_TOOLS = ['vidiq_trending_videos', 'vidiq_outliers', 'vidiq_video_transcript', 'vidiq_keyword_research']

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let out = 0
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return out === 0
}

function buildPrompt(r: Required<Pick<IdeasRequest, 'niche' | 'format' | 'count'>> & IdeasRequest) {
  const today = new Date().toISOString().slice(0, 10)
  const length =
    r.format === 'long'
      ? 'a 5–8 minute talking-head YouTube video (roughly 700–1,100 spoken words), with a strong hook, 3–5 clear sections and a natural close'
      : 'a 30–60 second vertical Short (roughly 90–150 spoken words): a hook in the first line, one idea, a fast payoff'

  return `Today is ${today}. I record a video every day and read it from a teleprompter. My niche: ${r.niche}.
${r.voice ? `About me and how I talk: ${r.voice}\n` : ''}
Please do this:

1. Use the vidIQ tools to find what is working in this niche right now. Start with trending videos and outliers (videos far outperforming their channel's usual views) from the last few days to two weeks. Read a transcript only when you need to understand why a video worked; at most 2 transcripts in total.
2. Pick the ${r.count} strongest, most distinct ideas. Prefer topics with real momentum that a solo creator can talk about to camera without footage.
3. For each idea, write an ORIGINAL teleprompter script for ${length}. Borrow the angle, the curiosity gap and the structure that made the source video work, never its wording. Do not copy or closely paraphrase any transcript.
${r.avoid?.length ? `4. Avoid repeating these recent ideas: ${r.avoid.join(' | ')}\n` : ''}
Writing rules for the scripts:
- Written to be spoken: short sentences, plain words, natural rhythm, contractions. First person, as me.
- Put a blank line between beats so it reads well on a prompter. No stage directions, emojis, hashtags or headings inside the script.
- Each script must open differently from the others (different first words and sentence shape).
- Only state facts you saw in the vidIQ data or that are well established. Never invent numbers, quotes, studies or product features. If a point needs checking before recording, add it to "checkBeforeRecording".

When you have finished researching, reply with ONLY one JSON object in a \`\`\`json code block, in exactly this shape:
{
  "ideas": [
    {
      "title": "short working title",
      "whyNow": "one or two sentences on why this is hot right now, based on the data",
      "hook": "the first line of the script",
      "script": "the full script, beats separated by blank lines",
      "checkBeforeRecording": ["claims to double-check, or empty"],
      "inspiredBy": [
        { "title": "source video title", "channel": "channel name", "url": "https://www.youtube.com/watch?v=...", "views": "view count as text", "why": "what made it work" }
      ]
    }
  ]
}`
}

async function handleIdeas(req: Request, env: Env): Promise<Response> {
  if (!env.APP_PASSCODE) return json({ error: 'not_configured', message: 'APP_PASSCODE is not set on the server yet.' }, 503)
  const pass = req.headers.get('x-tele24-passcode') ?? ''
  if (!timingSafeEqual(pass, env.APP_PASSCODE)) return json({ error: 'bad_passcode', message: 'That passcode is not right.' }, 401)

  const missing = [!env.ANTHROPIC_API_KEY && 'ANTHROPIC_API_KEY', !env.VIDIQ_API_KEY && 'VIDIQ_API_KEY'].filter(Boolean)
  if (missing.length) return json({ error: 'not_configured', message: `Missing on the server: ${missing.join(', ')}` }, 503)

  let body: IdeasRequest = {}
  try {
    body = (await req.json()) as IdeasRequest
  } catch {
    /* use defaults */
  }
  const niche = (body.niche ?? 'AI').toString().slice(0, 200) || 'AI'
  const format = body.format === 'long' ? 'long' : 'short'
  const count = Math.max(1, Math.min(5, Number(body.count) || 3))
  const voice = body.voice?.toString().slice(0, 600)
  const avoid = Array.isArray(body.avoid) ? body.avoid.slice(0, 20).map((s) => String(s).slice(0, 120)) : undefined

  const upstream = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY!,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'mcp-client-2025-11-20',
    },
    body: JSON.stringify({
      model: env.CLAUDE_MODEL || 'claude-sonnet-5-5',
      max_tokens: format === 'long' ? 16000 : 8000,
      stream: true,
      system:
        'You are a sharp, honest YouTube strategist and scriptwriter for a solo creator. You research with real data, explain why things work, and write original, speakable scripts. You never fabricate facts or copy other creators.',
      messages: [{ role: 'user', content: buildPrompt({ niche, format, count, voice, avoid }) }],
      mcp_servers: [{ type: 'url', url: VIDIQ_MCP_URL, name: 'vidiq', authorization_token: env.VIDIQ_API_KEY }],
      tools: [
        {
          type: 'mcp_toolset',
          mcp_server_name: 'vidiq',
          default_config: { enabled: false },
          configs: Object.fromEntries(VIDIQ_TOOLS.map((t) => [t, { enabled: true }])),
        },
      ],
    }),
  })

  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => '')
    let message = `Claude API error (${upstream.status}).`
    try {
      message = JSON.parse(text)?.error?.message ?? message
    } catch {
      /* keep generic */
    }
    return json({ error: 'upstream', status: upstream.status, message }, 502)
  }

  // Pass the event stream through untouched.
  return new Response(upstream.body, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  })
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname === '/api/ideas') {
      if (req.method !== 'POST') return json({ error: 'method' }, 405)
      try {
        return await handleIdeas(req, env)
      } catch (e) {
        return json({ error: 'server', message: e instanceof Error ? e.message : 'Unexpected error' }, 500)
      }
    }
    if (url.pathname === '/api/health') {
      return json({
        ok: true,
        configured: { anthropic: !!env.ANTHROPIC_API_KEY, vidiq: !!env.VIDIQ_API_KEY, passcode: !!env.APP_PASSCODE },
      })
    }
    return env.ASSETS.fetch(req)
  },
}
