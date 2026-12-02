import { useEffect, useRef } from 'react'

/**
 * Live audio level visualiser — real Web Audio analyser data.
 * Attach to an active mic stream via the audio service level subscription.
 */
export function AudioLevelVisualiser({
  level,
  active,
  barCount = 7,
  className,
}: {
  level: number
  active: boolean
  barCount?: number
  className?: string
}) {
  const prevLevels = useRef<number[]>(new Array(barCount).fill(0))

  // Shift a running history so bars look like a moving wave, not one value.
  useEffect(() => {
    prevLevels.current = [level, ...prevLevels.current.slice(0, -1)]
  }, [level])

  return (
    <div
      className={className}
      role="img"
      aria-label={active ? 'Live sound level indicator, currently receiving audio' : 'Sound level indicator, not active'}
    >
      <div className="flex h-16 items-end justify-center gap-2" aria-hidden="true">
        {Array.from({ length: barCount }).map((_, i) => {
          const value = active ? Math.max(0.15, prevLevels.current[i] ?? 0) : 0.12
          return (
            <span
              key={i}
              className="w-3 rounded-full bg-purple-deep/80 origin-bottom"
              style={{
                height: `${Math.max(8, Math.min(100, value * 100))}%`,
                transition: 'height 120ms ease-out',
              }}
            />
          )
        })}
      </div>
      {/* Screen-reader friendly numeric level */}
      <p className="sr-only" aria-live="off">
        {active ? `Current sound level: ${Math.round(level * 100)} percent` : 'No audio input.'}
      </p>
    </div>
  )
}
