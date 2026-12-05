import { Bell, Dog, Cat, CloudRain, Droplets, Baby, Laugh, MessageSquare, Music, Phone, DoorOpen, Hand, Microwave, AlertTriangle, Car, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/utils/helpers'
import type { SoundEvent } from '@/services/soundRecognitionService'

/** Category → icon + pastel tint for detection display. */
const CATEGORY_VISUALS: Record<string, { icon: LucideIcon; tint: string; label: string }> = {
  doorbell: { icon: DoorOpen, tint: 'bg-lavender-soft', label: 'Doorbell' },
  knock: { icon: Hand, tint: 'bg-lavender-soft', label: 'Door knocking' },
  ringing: { icon: Phone, tint: 'bg-blue-soft', label: 'Ringing' },
  // Keep older saved events readable under the combined label.
  phone: { icon: Phone, tint: 'bg-blue-soft', label: 'Ringing' },
  timer: { icon: Phone, tint: 'bg-blue-soft', label: 'Ringing' },
  alarm: { icon: AlertTriangle, tint: 'bg-yellow-soft', label: 'Alarm' },
  microwave: { icon: Microwave, tint: 'bg-mint-soft', label: 'Microwave' },
  appliance: { icon: Wrench, tint: 'bg-mint-soft', label: 'Appliance' },
  water: { icon: Droplets, tint: 'bg-blue-soft', label: 'Water running' },
  speech: { icon: MessageSquare, tint: 'bg-lavender-soft', label: 'People talking' },
  laughter: { icon: Laugh, tint: 'bg-yellow-soft', label: 'Laughter' },
  baby_crying: { icon: Baby, tint: 'bg-pink-soft', label: 'Baby crying' },
  dog: { icon: Dog, tint: 'bg-pink-soft', label: 'Dog barking' },
  cat: { icon: Cat, tint: 'bg-pink-soft', label: 'Cat meowing' },
  vehicle_horn: { icon: Car, tint: 'bg-yellow-soft', label: 'Vehicle horn' },
  rain: { icon: CloudRain, tint: 'bg-blue-soft', label: 'Rain' },
  music: { icon: Music, tint: 'bg-lavender-soft', label: 'Music' },
}

export function categoryVisual(category: string) {
  return CATEGORY_VISUALS[category] ?? { icon: Bell, tint: 'bg-surface', label: category }
}

/** Prominent "latest detected sound" card. */
export function SoundDetectionCard({
  event,
  showScore,
  label,
}: {
  event: SoundEvent
  showScore: boolean
  label: { detected: string; justNow: string; modelScore: string }
}) {
  const visual = categoryVisual(event.category)
  const Icon = visual.icon
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn('flex items-center gap-5 rounded-2xl border border-ink/10 p-6', visual.tint)}
    >
      <span aria-hidden="true" className="grid place-items-center w-16 h-16 rounded-2xl bg-white/70 shrink-0">
        <Icon size={32} className="text-purple-deep" />
      </span>
      <div className="min-w-0">
        <p className="text-2xl font-extrabold text-ink capitalize">
          {visual.label} {label.detected.toLowerCase()}
        </p>
        <p className="mt-1 text-ink leading-relaxed">{event.hint}</p>
        <p className="mt-1.5 text-sm text-ink-soft">
          {label.justNow}
          {showScore && (
            <span className="ml-2">
              · {label.modelScore}: {Math.round(event.score * 100)}
            </span>
          )}
        </p>
      </div>
    </div>
  )
}
