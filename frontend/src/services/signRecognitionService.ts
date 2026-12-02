/**
 * Sign recognition service (SignBridge, Phase 2+).
 *
 * ASL-to-text dictation is delegated to pluggable providers. Phase 2
 * defines the provider interface and an explicit unavailable state —
 * no provider is connected yet (Phase 4 integration; see
 * docs/asl_provider_research.md). No translations are ever simulated.
 */

export type AslProviderId = 'sign-speak' | 'sensifai' | 'local'

export interface AslRecognitionResult {
  /** Final, committed text for this recognition segment. */
  text: string
  /** Provider confidence when available (0..1). */
  confidence?: number
  /** Timestamp (ISO 8601). */
  timestamp: string
  /** Whether this is an interim (unstable) result. */
  interim: boolean
}

export type AslProviderStatus = 'unavailable' | 'ready' | 'active' | 'error'

export interface AslProvider {
  /** Stable provider identifier. */
  readonly id: AslProviderId
  /** Human-readable provider name. */
  readonly label: string
  /** Current status — honest, never faked. */
  readonly status: AslProviderStatus
  /** Why the provider is unavailable, when it is. */
  readonly unavailableReason?: string

  /** Initialise the provider (credentials, sessions). */
  initialise(): Promise<boolean>
  /** Start a recognition session on the given stream. */
  startRecognition(stream: MediaStream): Promise<boolean>
  /** Subscribe to interim + final results. */
  onResult(listener: (result: AslRecognitionResult) => void): () => void
  /** Stop recognition and release provider resources (not the stream). */
  stopRecognition(): void
  /** Last error, if any. */
  getLastError(): string | null
}

/**
 * Base provider: unimplemented, honest unavailable state. Real providers
 * (Sign-Speak primary) subclass this in Phase 4 with actual API calls.
 */
class UnavailableAslProvider implements AslProvider {
  readonly id: AslProviderId = 'local'
  readonly label = 'Not connected'
  readonly status: AslProviderStatus = 'unavailable'
  private listeners = new Set<(r: AslRecognitionResult) => void>()

  readonly unavailableReason =
    'ASL recognition is not connected yet. It will be integrated with an external provider in Phase 4.'

  async initialise(): Promise<boolean> {
    return false
  }

  async startRecognition(_stream: MediaStream): Promise<boolean> {
    return false
  }

  onResult(listener: (result: AslRecognitionResult) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  stopRecognition(): void {
    /* nothing to stop — never active */
  }

  getLastError(): string | null {
    return null
  }
}

const signRecognitionService = {
  provider: null as AslProvider | null,

  /** Get the active provider, lazily creating the (unavailable) default. */
  getProvider(): AslProvider {
    if (!this.provider) this.provider = new UnavailableAslProvider()
    return this.provider
  },

  /** Select a provider by id (Phase 4 will register real providers). */
  setProvider(provider: AslProvider) {
    if (this.provider?.status === 'active') this.provider.stopRecognition()
    this.provider = provider
  },

  /** Honest capability report for the UI. */
  isRecognitionAvailable(): boolean {
    return this.getProvider().status === 'ready' || this.getProvider().status === 'active'
  },
}

export default signRecognitionService
