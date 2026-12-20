// Teli — Tele24's little mint companion. An original character: a soft blob with
// big eyes that follow your reading position and change mood with your speed.

export type Mood = 'sleepy' | 'calm' | 'happy' | 'wow' | 'wrap' | 'idle'

interface Props {
  size?: number
  mood?: Mood
  /** 0 = looking up, 1 = looking down */
  look?: number
  className?: string
  title?: string
}

export function Teli({ size = 64, mood = 'happy', look = 0.5, className = '', title }: Props) {
  const py = (Math.max(0, Math.min(1, look)) - 0.5) * 10
  const eyeRy = mood === 'wow' ? 36 : 32
  const sleepy = mood === 'sleepy'

  return (
    <svg
      className={`teli teli--${mood} ${className}`}
      width={size}
      height={size}
      viewBox="0 0 200 200"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <g className="teli__body">
        <path
          d="M100 22c46 0 78 30 78 76 0 46-28 82-78 82S22 144 22 98c0-46 32-76 78-76z"
          fill="var(--mint)"
          stroke="var(--ink)"
          strokeWidth="8"
        />
        {/* little sprout on top */}
        <path d="M100 24c0-10 4-16 12-18" fill="none" stroke="var(--ink)" strokeWidth="7" strokeLinecap="round" />
        <path d="M110 8c10-4 20 0 22 8-10 4-18 2-22-8z" fill="var(--mint-deep)" stroke="var(--ink)" strokeWidth="5" />

        {/* cheeks */}
        <circle cx="54" cy="122" r="11" fill="var(--peach)" opacity="0.9" />
        <circle cx="146" cy="122" r="11" fill="var(--peach)" opacity="0.9" />

        {/* eyes */}
        {sleepy ? (
          <g fill="none" stroke="var(--ink)" strokeWidth="7" strokeLinecap="round">
            <path d="M62 96q14 10 28 0" />
            <path d="M110 96q14 10 28 0" />
          </g>
        ) : mood === 'wrap' ? (
          <g fill="none" stroke="var(--ink)" strokeWidth="7" strokeLinecap="round">
            <path d="M62 100q14-16 28 0" />
            <path d="M110 100q14-16 28 0" />
          </g>
        ) : (
          <g className="teli__eyes">
            <ellipse cx="76" cy="94" rx="12" ry={eyeRy / 2} fill="var(--ink)" />
            <ellipse cx="124" cy="94" rx="12" ry={eyeRy / 2} fill="var(--ink)" />
            <g style={{ transform: `translateY(${py}px)`, transition: 'transform 300ms ease' }}>
              <circle cx="80" cy="88" r="4.5" fill="#fff" />
              <circle cx="128" cy="88" r="4.5" fill="#fff" />
            </g>
          </g>
        )}

        {/* mouth */}
        {mood === 'wow' ? (
          <ellipse cx="100" cy="134" rx="9" ry="11" fill="var(--ink)" />
        ) : mood === 'sleepy' ? (
          <path d="M92 134h16" stroke="var(--ink)" strokeWidth="7" strokeLinecap="round" />
        ) : (
          <path
            d={mood === 'calm' || mood === 'idle' ? 'M88 130q12 8 24 0' : 'M84 128q16 16 32 0'}
            fill="none"
            stroke="var(--ink)"
            strokeWidth="7"
            strokeLinecap="round"
          />
        )}
      </g>
      {sleepy && (
        <text x="160" y="46" className="teli__z" fontSize="30" fontWeight="800" fill="var(--ink)">
          z
        </text>
      )}
    </svg>
  )
}
