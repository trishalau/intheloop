# Speech Recognition (Phase 3)

## Provider selected

**Browser Web Speech API** (Option A in the spec). Decision rationale:

- Zero backend model hosting, no API keys, no per-minute cost.
- Provides live interim + final results — exactly the live-caption use case.
- Already available in Chrome and Edge, which cover the primary desktop target.
- Simplest reliable implementation per the spec's "implement one primary
  provider before adding alternatives".

Not selected: Deepgram/streaming APIs (require credentials and account
setup we don't have), Whisper server-side (adds latency and hosting cost
for live captions; remains the Phase 5 fallback for VoiceBridge file
transcription, where its accuracy profile fits better).

## Supported languages

| Code | Language | Notes |
| --- | --- | --- |
| `en-MY` | English (Malaysia) | Default |
| `en-US` | English (US) | Fallback for other accents |
| `ms-MY` | Bahasa Melayu | Verified code for the Web Speech API |
| `zh-CN` | Mandarin (普通话) | Simplified Chinese output |

Language is selected per session (TalkTogether setup, or the global
speech-language preference in Settings). Mixed-language (code-switching)
conversations are **not** reliably supported by the Web Speech API in a
single session — the engine recognises one language at a time. Users
switching language mid-conversation must change the selector.

## Browser compatibility

| Browser | Status |
| --- | --- |
| Chrome (desktop + Android) | ✅ full support |
| Edge | ✅ full support |
| Safari 14.1+ | ⚠️ partial — uses the same API; reliability varies by version |
| Firefox | ❌ not supported — the service reports `unsupported` and the UI falls back to typed communication |

Detection is dynamic: `speechRecognitionService.isSupported()` checks for
`SpeechRecognition`/`webkitSpeechRecognition` at runtime, and pages show a
clear "browser not supported" state with typing as the alternative.

## Service interface

`frontend/src/services/speechRecognitionService.ts`:

- `isSupported()` / `isLanguageSupported(lang)`
- `start(language?)` — requests the mic (shared audioService, speech mode)
  and starts recognition
- `pause()` / `resume()` / `stop()` — user intent is never overridden
- `setLanguage(lang)` — hot language switch (restarts the engine)
- `onSegment(cb)` — final `TranscriptSegment`s (typed structure below)
- `onInterim(cb)` — rolling interim text (never appended to the transcript)
- `onStatus(cb)` — `idle | starting | listening | paused | error | unsupported | denied | ended`

```typescript
interface TranscriptSegment {
  id: string
  text: string
  timestamp: string        // ISO 8601
  startTimeMs: number      // ms since session start
  endTimeMs?: number
  language?: string
  speaker?: string         // only when genuinely known ('you' for typed)
  confidence?: number      // only when the provider reports one
  isFinal: boolean
  source: 'speech' | 'typed'
}
```

## Reliability behaviour

- **Interim vs final**: interim results update a live buffer only; only
  FINAL results become transcript segments — interim text never pollutes
  the transcript.
- **Auto-recovery**: the Web Speech engine ends itself after silence
  timeouts; while the user's session is active the service restarts it
  automatically (~300 ms). If the user paused or stopped, restart never
  happens — explicit intent wins.
- **Duplicate prevention**: the final text of the last segment is
  remembered; an engine restart re-emitting the same text is dropped.
- **Permission denial** → `denied` status surfaced in the UI.
- **Network errors** → `error` status with auto-recovery attempts.
- **Microphone ownership**: the service acquires the mic via the shared
  `audioService` (speech mode: echo cancellation ON so text-to-speech
  output is not re-recognised; HearHome uses raw mode for environmental
  sounds). Only one module holds the mic at a time; leaving a module
  releases it.

## Known limitations

- Chrome's implementation sends audio to Google servers for processing
  (a browser-level behaviour, not app-configurable). The consent reminder
  in TalkTogether covers this.
- Recognition quality degrades with distance/noise; phone-quality mics
  are noticeably worse than headset mics.
- Long continuous sessions can occasionally drop words around engine
  restarts (inherent to the API's stop/start model).
- No speaker diarisation: the Web Speech API cannot distinguish speakers.
  Captions are unlabelled; only the user's own typed messages are
  labelled "You". This is documented in the UI.
- Firefox users get typed-only communication (honest unsupported state).

## Phase 5 reuse plan

- **VoiceBridge**: will add server-side Whisper transcription for audio
  files (accuracy over latency) — the `POST /api/speech/transcribe` stub
  remains reserved.
- **ClearVisit**: reuses this service wholesale for appointment live captions.
- **QueueSense**: reuses `onSegment` events for announcement listening.
