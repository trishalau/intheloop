/**
 * Hero illustration: sound waves flowing into text bubbles joined by a loop —
 * the core product story ("sound becomes visible connection").
 */

export function HeroIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 400 200"
      className={className}
      role="img"
      aria-labelledby="hero-illustration-title"
      focusable="false"
    >
      <title id="hero-illustration-title">Sound waves transforming into text bubbles and a connecting loop</title>

      {/* Sound waves on the left */}
      <g stroke="#7250A8" strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.9">
        <path d="M20 100 q10 -22 20 0 q10 22 20 0" />
        <path d="M14 78 q4 -14 8 0 M14 122 q4 14 8 0" opacity="0.55" />
        <path d="M6 62 q6 -18 12 0 M6 138 q6 18 12 0" opacity="0.3" />
      </g>

      {/* Connecting loop */}
      <g fill="none" strokeLinecap="round">
        <path
          d="M70 100 C 110 40, 170 40, 200 85 C 225 122, 275 130, 300 100"
          stroke="#7250A8"
          strokeWidth="6"
          opacity="0.5"
        />
        <circle cx="185" cy="72" r="8" fill="#7250A8" opacity="0.85" stroke="none" />
      </g>

      {/* Text bubbles on the right */}
      <g>
        <rect x="255" y="52" width="110" height="44" rx="14" fill="#FFF0C2" />
        <g stroke="#30283D" strokeWidth="3.5" strokeLinecap="round">
          <line x1="272" y1="68" x2="330" y2="68" />
          <line x1="272" y1="80" x2="312" y2="80" />
        </g>
        <rect x="235" y="106" width="118" height="44" rx="14" fill="#E9DFF8" />
        <g stroke="#30283D" strokeWidth="3.5" strokeLinecap="round">
          <line x1="252" y1="122" x2="316" y2="122" />
          <line x1="252" y1="134" x2="290" y2="134" />
        </g>
        <path d="M262 150 l-6 12 14 -8 z" fill="#E9DFF8" />
      </g>
    </svg>
  )
}
