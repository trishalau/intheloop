# SignBridge (Phase 4)

ASL-to-text dictation: the sign language equivalent of voice typing.

## Selected provider

**Sign-Speak** (https://www.sign-speak.com/). All endpoint details below
are verified from the official React SDK source (`sign-speak-react-sdk`
v0.7.3, `src/network/rest.ts`) — not invented:

- **REST endpoint:** `POST https://api.sign-speak.com/recognize-sign`
- **Auth:** `X-api-key: <key>` header (server-side; the key never
  reaches the browser)
- **Request:** `{ payload: <base64 video>, single_recognition_mode: true,
  request_class: "BLOCKING", model: "SLR.2.sm" }`
- **Batch mode:** a 202 response returns `{ batch_id }` → poll
  `GET /recognize-sign/{batch_id}` (1 s interval, up to 30 attempts,
  matching the SDK's logic)
- **Response:** `RecognitionResult { feedback_id, prediction: [
  { prediction, confidence (log-prob), timestamp_start_sec,
  timestamp_end_sec, finished } ] }`

Alternative not selected: Sensifai SignTalk (fully documented, but its
privacy research showed Sign-Speak as the intended primary; the
`SENSIFAI_API_KEY` config slot remains). No local model was integrated
(see asl_provider_research.md for the assessed offline fallbacks).

## Recognition modes

### Record & Translate — implemented

1. Start Recording (camera activates on the same click — never before).
2. Sign a short message (auto-stops at 60 s; manual stop any time).
3. The video (WebM/VP9, 1 Mbps, 500 ms timeslice — matching the SDK's
   own recording settings) is uploaded to our backend.
4. The backend proxies to Sign-Speak (base64, BLOCKING, batch-poll) and
   returns recognised text segments.
5. Segments appear as results and append to the message composer.

Also supports **uploading a pre-recorded video** (webm/mp4/mov, ≤60 MB).

### Live Signing — not implemented (honest)

Sign-Speak's streaming mode (`wss://api.sign-speak.com/stream-recognize-sign`)
authenticates with a client-side key message and streams MediaRecorder
chunks as binary frames. That requires a PUBLIC client key embedded in
the browser bundle; our architecture keeps keys exclusively on the
backend. The Live tab explains this and directs users to Record &
Translate. If Sign-Speak later offers a backend-issued restricted token,
the provider service can be extended without UI changes.

## Architecture

```text
browser                    backend                     Sign-Speak
   │                          │                            │
   │ GET /api/signs/capabilities                          │
   │─────────────────────────>│  (key presence only)       │
   │<── honest availability ──│                            │
   │                          │                            │
   │ POST /api/signs/recognise (multipart video)           │
   │─────────────────────────>│  base64 + X-api-key ──────>│
   │                          │<── 202 {batch_id} ─────────│
   │                          │  GET /recognize-sign/{id} ─>│ (poll)
   │                          │<── RecognitionResult ──────│
   │<── normalised segments ──│                            │
```

- `frontend/src/services/signRecognitionService.ts` — client provider
  (availability probe, recogniseVideo, result listeners).
- `backend/app/services/asl_service.py` — provider proxy with the
  verified schema, batch polling, and honest error mapping
  (401/403 → invalid key; 429 → quota; 202 → poll; empty predictions →
  422 "no signs recognised").
- `backend/app/routes/signs.py` — input validation (video type/size),
  temporary processing in memory, no video persistence.

## Message composer

- Recognised segments append in chronological order; interim handling
  is N/A for clip recognition (results are final).
- **Manual edits are never overwritten**: once the user edits, the
  message field becomes the source of truth and new recognition appends
  below their text.
- Remove-last-segment, Undo (edit history), Clear.
- **Copy**, **Speak** (reuses the shared textToSpeechService), **Share**
  (Web Share API with clipboard fallback), **Full-screen card** (reuses
  the SpeakForMe communication card with adjustable sizes).
- **Translation** into Bahasa Melayu / Mandarin via `/api/translate`
  (original English preserved; translation shown in a labelled panel).
- **Improve** (grammar / clearer / polite / shorten) via
  `/api/communication/rewrite` — the rewrite is always shown for review
  and only replaces the message on explicit approval. Recognition never
  depends on Gemini: both are optional additions.

## Environment configuration

```env
ASL_PROVIDER=sign-speak
SIGN_SPEAK_API_KEY=        # from client.sign-speak.com (PRIVATE key, server-side only)
SIGN_SPEAK_MODEL=SLR.2.sm
```

Missing credentials never crash anything: `/api/signs/capabilities`
reports `available: false` with the reason, the UI shows a clear
warning, and the composer/copy/speak/share/full-screen all still work.

## Privacy behaviour

- Camera activates only on explicit user action; released on leaving
  SignBridge or stopping.
- Recording indicator (red dot + timer) while recording.
- Video is processed in memory and never stored by our backend;
  the provider processes it under their terms (their privacy policy
  grants perpetual retention/training on submitted video — noted in
  asl_provider_research.md as a deployment consideration).
- The UI states plainly that video is sent to the recognition service.
- Recognition can make mistakes and is not a replacement for a
  qualified interpreter — stated in the module footer.

## Test results (automated)

- **82 backend tests** (11 new for signs: honest 503 without key,
  validation order, verified request schema against a mocked provider,
  batch polling, empty-prediction 422, capabilities wiring).
- **54 frontend tests** — typecheck, lint (0 errors) and production
  build clean.
- **Live recognition: blocked on credentials** — `SIGN_SPEAK_API_KEY`
  is empty on this machine, so no genuine ASL video has been processed
  yet. The request/response path is verified against the SDK's
  documented schema via mocked tests. The moment a key is added to
  `backend/.env`, Record & Translate goes live with no code changes.
- Real-ASL testing with the intended user (spec §22 scenarios: "Hello,
  how are you?", "Thank you", etc.) is pending credentials.

## Known limitations

- Live streaming not implemented (client-key architecture conflict —
  see above).
- Provider quota/rate limits are undocumented by Sign-Speak; a 429 is
  surfaced honestly as "quota exhausted".
- Long videos (>60 s) are auto-stopped; the provider's own duration
  limits are undocumented in the SDK.
- Recognition quality depends on lighting/framing; the framing hint is
  always displayed.
