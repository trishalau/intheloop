/**
 * Central API client — all backend communication goes through here.
 * Production uses the same-origin Flask API; local development can override
 * the backend URL with VITE_API_BASE_URL.
 */

// Production frontend and Flask API share the Vercel domain. Local dev keeps
// the separate Flask server URL, which can be overridden in frontend/.env.
const BASE_URL = import.meta.env.PROD
  ? ''
  : (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000')
// App POST endpoints are AI-backed and can use one fast fallback attempt.
// Keep the browser open long enough to receive that result (Vercel functions
// have a 45-second ceiling).
const DEFAULT_TIMEOUT_MS = 35_000

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
  timeoutMs?: number
  signal?: AbortSignal
  isFile?: boolean
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, timeoutMs = DEFAULT_TIMEOUT_MS, signal, isFile = false } = options

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs)
  const onExternalAbort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', onExternalAbort, { once: true })

  try {
    const headers: Record<string, string> = {}
    if (body !== undefined && !isFile) headers['Content-Type'] = 'application/json'

    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      credentials: 'omit',
      signal: controller.signal,
      body: body === undefined ? undefined : isFile ? (body as BodyInit) : JSON.stringify(body),
    })

    if (!res.ok) {
      let message = `Request failed (${res.status})`
      try {
        const data = await res.json()
        if (data?.error?.message) message = data.error.message
        else if (typeof data?.error === 'string') message = data.error
      } catch {
        /* non-JSON error body */
      }
      throw new ApiError(message, res.status)
    }

    return (await res.json()) as T
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', onExternalAbort)
  }
}

/** Backend wraps payloads in { status, data } (or { status, error }). */
interface Envelope<T> {
  status: string
  data?: T
}

export interface HealthResponse {
  status: string
  environment: string
  version: string
  time: string
}

export interface CapabilitiesResponse {
  gemini: boolean
  database: boolean
  features: Record<string, boolean>
  sound_model?: {
    available: boolean
    loading: boolean
    model: string
    classes: number
    categories: string[]
    error: string | null
  }
}

export const api = {
  baseUrl: BASE_URL,

  async health(signal?: AbortSignal): Promise<HealthResponse> {
    const body = await request<Envelope<HealthResponse>>('/api/health', { signal, timeoutMs: 30000 })
    return body.data ?? { status: 'unknown', environment: 'unknown', version: '', time: '' }
  },

  async capabilities(signal?: AbortSignal): Promise<CapabilitiesResponse> {
    const body = await request<Envelope<CapabilitiesResponse>>('/api/capabilities', { signal, timeoutMs: 30000 })
    return body.data ?? { gemini: false, database: false, features: {} }
  },

  post<T>(path: string, body?: unknown, signal?: AbortSignal, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
    return request<Envelope<T> | T>(path, { method: 'POST', body, signal, timeoutMs }).then((response) => {
      if (response && typeof response === 'object' && 'status' in response && 'data' in response) {
        return response.data as T
      }
      return response as T
    })
  },

  async uploadFile<T>(
    path: string,
    file: File | Blob,
    signal?: AbortSignal,
    filename?: string,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fields: Record<string, string> = {},
  ): Promise<T> {
    const form = new FormData()
    const name = filename ?? (file instanceof File ? file.name : 'chunk.webm')
    form.append('file', file, name)
    Object.entries(fields).forEach(([key, value]) => form.append(key, value))
    const body = await request<Envelope<T>>(path, { method: 'POST', body: form, isFile: true, signal, timeoutMs })
    return body.data as T
  },

  /** GET an endpoint that returns the standard envelope. */
  async get<T>(path: string, signal?: AbortSignal, timeoutMs = 8000): Promise<T> {
    const body = await request<Envelope<T>>(path, { signal, timeoutMs })
    return body.data as T
  },
}
