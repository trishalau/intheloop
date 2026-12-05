import { api } from './api'
import audioService from './audioService'

const MODEL = 'models/gemini-3.5-transcribe-live'
const SAMPLE_RATE = 16_000
// Keep this in sync with LIVE_TRANSCRIPTION_LANGUAGE_HINTS on the backend.
// The API treats these BCP-47 codes as hints while still allowing code-switching.
const LANGUAGE_HINTS = ['en-US', 'ms-MY', 'yue-Hant-HK', 'cmn-Hans-CN']

export interface LiveTranscriptionCallbacks {
  onStatus: (status: 'starting' | 'listening' | 'paused' | 'error') => void
  onInterim: (text: string) => void
  onFinal: (text: string) => void
  onError: (reason: string) => void
}

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined
  return window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
}

function encodePcm16(input: Float32Array, inputRate: number): string {
  const ratio = inputRate / SAMPLE_RATE
  const outputLength = Math.floor(input.length / ratio)
  const bytes = new Uint8Array(outputLength * 2)
  const view = new DataView(bytes.buffer)

  for (let i = 0; i < outputLength; i++) {
    const start = Math.floor(i * ratio)
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)))
    let sample = 0
    for (let j = start; j < end; j++) sample += input[j]
    sample /= end - start
    const clipped = Math.max(-1, Math.min(1, sample))
    view.setInt16(i * 2, clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff, true)
  }

  let binary = ''
  const stride = 0x8000
  for (let i = 0; i < bytes.length; i += stride) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + stride, bytes.length)))
  }
  return btoa(binary)
}

async function decodeWebSocketFrame(data: unknown): Promise<string> {
  if (typeof data === 'string') return data
  if (typeof Blob !== 'undefined' && data instanceof Blob) return data.text()
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data)
  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  }
  throw new Error('live-api-unsupported-frame')
}

const geminiLiveTranscriptionService = {
  callbacks: null as LiveTranscriptionCallbacks | null,
  socket: null as WebSocket | null,
  context: null as AudioContext | null,
  source: null as MediaStreamAudioSourceNode | null,
  processor: null as ScriptProcessorNode | null,
  silentGain: null as GainNode | null,
  active: false,
  paused: false,
  ready: false,
  everConnected: false,
  reconnectAttempts: 0,
  reconnectTimer: null as ReturnType<typeof setTimeout> | null,

  isSupported(): boolean {
    return (
      typeof WebSocket !== 'undefined' &&
      !!navigator.mediaDevices?.getUserMedia &&
      !!getAudioContextConstructor()
    )
  },

  async start(callbacks: LiveTranscriptionCallbacks): Promise<boolean> {
    this.stop()
    if (!this.isSupported()) {
      callbacks.onError('live-audio-unsupported')
      return false
    }

    this.callbacks = callbacks
    this.active = true
    this.paused = false
    this.ready = false
    this.everConnected = false
    this.reconnectAttempts = 0
    callbacks.onStatus('starting')

    try {
      const AudioContextCtor = getAudioContextConstructor()
      if (!AudioContextCtor) throw new Error('audio-context-unsupported')
      // Create and resume during the Start button gesture so browsers allow
      // the audio graph to run once the microphone stream arrives.
      this.context = new AudioContextCtor()
      await this.context.resume()

      const stream = await audioService.acquire({ speechMode: true })
      if (!this.active) {
        audioService.release()
        return false
      }
      // Request the short-lived Live API token after the permission prompt so
      // its one-minute session-start window cannot expire while the user waits.
      const { token } = await api.post<{ token: string }>('/api/conversations/live-transcription-token', {})
      if (!this.active) return false

      this.source = this.context.createMediaStreamSource(stream)
      this.processor = this.context.createScriptProcessor(4096, 1, 1)
      this.silentGain = this.context.createGain()
      this.silentGain.gain.value = 0
      this.processor.onaudioprocess = (event) => {
        if (!this.active || this.paused || !this.ready || this.socket?.readyState !== WebSocket.OPEN) return
        const data = encodePcm16(event.inputBuffer.getChannelData(0), this.context?.sampleRate ?? SAMPLE_RATE)
        try {
          this.socket.send(JSON.stringify({
            realtimeInput: {
              audio: { data, mimeType: `audio/pcm;rate=${SAMPLE_RATE}` },
            },
          }))
        } catch {
          // The Live API close handler will reconnect or report the failure.
        }
      }
      this.source.connect(this.processor)
      this.processor.connect(this.silentGain)
      this.silentGain.connect(this.context.destination)

      await this.connectSocket(token)
      return true
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'live-transcription-start-failed'
      if (this.active) {
        this.callbacks?.onError(reason)
        this.stop()
      }
      return false
    }
  },

  async requestToken(): Promise<string> {
    const response = await api.post<{ token: string }>('/api/conversations/live-transcription-token', {})
    if (!response.token) throw new Error('live-token-missing')
    return response.token
  },

  async connectSocket(token: string): Promise<void> {
    if (!this.active) return
    this.ready = false
    const url = new URL(
      'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained',
    )
    url.searchParams.set('access_token', token)

    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url)
      this.socket = socket
      let settled = false
      const setupTimeout = setTimeout(() => {
        if (settled) return
        settled = true
        reject(new Error('live-transcription-setup-timeout'))
        socket.close()
      }, 15_000)

      const settle = (error?: Error) => {
        if (settled) return
        settled = true
        clearTimeout(setupTimeout)
        if (error) reject(error)
        else resolve()
      }

      socket.onopen = () => {
        socket.send(JSON.stringify({
          setup: {
            model: MODEL,
            generationConfig: { responseModalities: ['TEXT'] },
            inputAudioTranscription: { languageCodes: LANGUAGE_HINTS, mode: 'VERBATIM' },
          },
        }))
      }

      socket.onmessage = async (event) => {
        let message: Record<string, any>
        try {
          const frame = await decodeWebSocketFrame(event.data)
          const parsed: unknown = JSON.parse(frame)
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('invalid-message-shape')
          }
          message = parsed as Record<string, any>
        } catch {
          settle(new Error('live-transcription-invalid-response'))
          socket.close()
          return
        }

        if (message.error) {
          const reason = typeof message.error.message === 'string' ? message.error.message : 'live-api-error'
          settle(new Error(reason))
          socket.close()
          return
        }

        if (message.setupComplete) {
          this.ready = true
          this.everConnected = true
          this.reconnectAttempts = 0
          this.callbacks?.onStatus('listening')
          settle()
        }

        const content = message.serverContent
        const interim = content?.interimInputTranscription?.text
        if (typeof interim === 'string') this.callbacks?.onInterim(interim)
        const finalText = content?.inputTranscription?.text
        if (typeof finalText === 'string' && finalText.trim()) {
          this.callbacks?.onInterim('')
          this.callbacks?.onFinal(finalText.trim())
        }
      }

      socket.onerror = () => {
        settle(new Error('live-api-websocket-error'))
      }

      socket.onclose = (event) => {
        this.ready = false
        if (this.socket === socket) this.socket = null
        settle(new Error(`live-api-closed-${event.code}`))
        if (this.active && !this.paused && this.everConnected) this.scheduleReconnect()
      }
    })
  },

  scheduleReconnect() {
    if (this.reconnectTimer || !this.active || this.paused) return
    if (this.reconnectAttempts >= 5) {
      this.callbacks?.onError('live-api-reconnect-failed')
      this.stop()
      return
    }
    this.reconnectAttempts++
    this.callbacks?.onStatus('starting')
    const delay = Math.min(1000 * 2 ** (this.reconnectAttempts - 1), 8000)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      void this.requestToken()
        .then((token) => this.connectSocket(token))
        .catch(() => this.scheduleReconnect())
    }, delay)
  },

  pause() {
    if (!this.active || this.paused) return
    this.paused = true
    this.callbacks?.onStatus('paused')
  },

  resume() {
    if (!this.active || !this.paused) return
    this.paused = false
    if (this.ready && this.socket?.readyState === WebSocket.OPEN) {
      this.callbacks?.onStatus('listening')
    } else {
      this.callbacks?.onStatus('starting')
      void this.requestToken()
        .then((token) => this.connectSocket(token))
        .catch((error) => this.callbacks?.onError(error instanceof Error ? error.message : 'live-api-reconnect-failed'))
    }
  },

  stop() {
    const socket = this.socket
    this.active = false
    this.paused = false
    this.ready = false
    this.everConnected = false
    this.callbacks?.onInterim('')
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.processor?.disconnect()
    if (this.processor) this.processor.onaudioprocess = null
    this.source?.disconnect()
    this.silentGain?.disconnect()
    this.processor = null
    this.source = null
    this.silentGain = null
    if (socket?.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
      } catch {
        // The connection may already be closing.
      }
    }
    socket?.close(1000, 'user-stopped')
    this.socket = null
    void this.context?.close().catch(() => undefined)
    this.context = null
    void audioService.release()
    this.callbacks = null
  },
}

export default geminiLiveTranscriptionService
