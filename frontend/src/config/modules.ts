import {
  Bell,
  CalendarCheck,
  Hand,
  ListChecks,
  MessageCircle,
  Mic,
  Phone,
  Users,
  Video,
  type LucideIcon,
} from 'lucide-react'
import { APP_TAGLINE } from './app'

export type ModuleId =
  | 'hear-home'
  | 'talk-together'
  | 'sign-bridge'
  | 'speak-for-me'
  | 'voice-bridge'
  | 'clear-visit'
  | 'queue-sense'

export type ModuleCategory = 'flagship' | 'everyday'

export interface ModuleConfig {
  id: ModuleId
  name: string
  description: string
  heroDescription: string
  icon: LucideIcon
  route: string
  category: ModuleCategory
  /** Tailwind background / foreground classes for the module colour identity. */
  tint: { bg: string; fg: string; soft: string }
  /** Capability flags for Phase 1 (what is functional now). */
  phase1: { microphone?: boolean; camera?: boolean; textToSpeech?: boolean; fileUpload?: boolean }
}

const LAVENDER = { bg: 'bg-lavender-soft', fg: 'text-ink', soft: 'bg-lavender-soft/60' }
const YELLOW = { bg: 'bg-yellow-soft', fg: 'text-ink', soft: 'bg-yellow-soft/60' }
const MINT = { bg: 'bg-mint-soft', fg: 'text-ink', soft: 'bg-mint-soft/60' }
const BLUE = { bg: 'bg-blue-soft', fg: 'text-ink', soft: 'bg-blue-soft/60' }
const PINK = { bg: 'bg-pink-soft', fg: 'text-ink', soft: 'bg-pink-soft/60' }

export const MODULES: ModuleConfig[] = [
  {
    id: 'hear-home',
    name: 'HearHome',
    description: 'Make the sounds around you visible.',
    heroDescription:
      'HearHome listens for everyday sounds around your home — like a doorbell, knock or alarm — and turns them into clear visual notifications.',
    icon: Bell,
    route: '/hear-home',
    category: 'flagship',
    tint: LAVENDER,
    phase1: { microphone: true },
  },
  {
    id: 'talk-together',
    name: 'TalkTogether',
    description: 'Be part of every conversation.',
    heroDescription:
      'TalkTogether provides live captions for family and group conversations, with summaries and key points so you never miss out.',
    icon: Users,
    route: '/talk-together',
    category: 'flagship',
    tint: YELLOW,
    phase1: { microphone: true },
  },
  {
    id: 'sign-bridge',
    name: 'SignBridge',
    description: 'Communicate through camera-powered gesture shortcuts and personalised signs.',
    heroDescription:
      'SignBridge turns supported hand gestures and your own saved signs into messages you can edit, copy, share, display or speak.',
    icon: Hand,
    route: '/sign-bridge',
    category: 'flagship',
    tint: MINT,
    phase1: { camera: true },
  },
  {
    id: 'speak-for-me',
    name: 'SpeakForMe',
    description: 'Communicate independently through text and speech.',
    heroDescription:
      'SpeakForMe turns what you type into clear speech, with quick phrases you use every day — so conversations flow both ways.',
    icon: MessageCircle,
    route: '/speak-for-me',
    category: 'everyday',
    tint: BLUE,
    phase1: { textToSpeech: true },
  },
  {
    id: 'voice-bridge',
    name: 'VoiceBridge',
    description: 'Understand voice messages through transcription and translation.',
    heroDescription:
      'VoiceBridge transcribes and translates voice messages you receive, highlights the important parts and suggests how to reply.',
    icon: Phone,
    route: '/voice-bridge',
    category: 'everyday',
    tint: PINK,
    phase1: { fileUpload: true },
  },
  {
    id: 'clear-visit',
    name: 'ClearVisit',
    description: 'Navigate appointments with accessible communication.',
    heroDescription:
      'ClearVisit helps you prepare questions, follow the conversation live and leave every appointment with clear notes and next steps.',
    icon: CalendarCheck,
    route: '/clear-visit',
    category: 'everyday',
    tint: MINT,
    phase1: { textToSpeech: true },
  },
  {
    id: 'queue-sense',
    name: 'QueueSense',
    description: 'Follow spoken queue numbers and public announcements.',
    heroDescription:
      'QueueSense listens to public announcements, spots your queue number and alerts you the moment it is called.',
    icon: ListChecks,
    route: '/queue-sense',
    category: 'everyday',
    tint: YELLOW,
    phase1: { microphone: true },
  },
]

export const FLAGSHIP_MODULES = MODULES.filter((m) => m.category === 'flagship')
export const EVERYDAY_MODULES = MODULES.filter((m) => m.category === 'everyday')

export function getModule(id: ModuleId): ModuleConfig {
  const mod = MODULES.find((m) => m.id === id)
  if (!mod) throw new Error(`Unknown module: ${id}`)
  return mod
}

/** Quick-access icons for shared services (dashboard device readiness etc.). */
export const SERVICE_ICONS = { microphone: Mic, camera: Video, hand: Hand } as const

export const BRAND = { name: 'InTheLoop', wordmark: 'intheloop.', tagline: APP_TAGLINE }
