# InTheLoop — Architecture

Status: **Phase 4 complete.** This document records the architecture,
feasibility findings and known risks. Phase 2 added real YAMNet sound
classification (HearHome) and the SignBridge ASL revision. Phase 3
added the shared speech recognition engine, TalkTogether (live
captions + Gemini Catch Me Up/Q&A) and the SpeakForMe three-mode
communication experience. Phase 4 added experimental Gemini ASL recognition
for recorded clips and sampled webcam frames; the backend keeps the API key.

## 1. System overview

```text
┌────────────────────────────┐        ┌───────────────────────────┐
│  Frontend (React SPA)      │  HTTP  │  Backend (Flask)          │
│  Vercel (planned)          │ ────►  │  Render (planned)         │
│                            │  JSON  │                           │
│  services/ layer owns:     │        │  app factory + blueprints │
│  · microphone (WebAudio)   │        │  · /api/health, /config,  │
│  · camera (getUserMedia)   │        │    /api/capabilities      │
│  · TTS (SpeechSynthesis)   │        │  · honest 501 stubs for   │
│  · notifications (visual)  │        │    future module routes   │
│  · local storage/activity  │        │  · Gemini service (keys   │
│  · api client (fetch)      │        │    never leave backend)   │
└────────────────────────────┘        └────────────┬──────────────┘
                                                   │ (later phases)
                                        ┌──────────▼──────────┐
                                        │  Supabase Postgres   │
                                        │  RLS-protected       │
                                        └─────────────────────┘
```

Key principles:

- **Privacy first.** Mic/camera activate only on explicit user action; raw
  audio/video is never saved by default; transcripts stay in the browser in
  guest mode; API keys live only on the backend.
- **Honesty about capability.** Unimplemented features return 501 from the
  backend and render explicit "not yet available" states in the UI. Nothing
  fabricates results.
- **One owner per device.** `audioService` and `cameraService` are singletons;
  modules borrow and release them so the mic/camera indicator reflects reality.

## 2. Frontend architecture

### Module registry (single source of truth)

`src/config/modules.ts` defines every module: id, name, descriptions, icon,
route, colour tint and Phase 1 capability flags. Pages, navigation, the
dashboard, Tools and Activity all read from it — no duplicated module data.

### Service layer

| Service | Phase 1 status | Notes |
| --- | --- | --- |
| `api.ts` | **functional** | fetch wrapper, timeouts, abort, error envelope |
| `audioService.ts` | **functional** | permission flow, stream ownership, analyser levels, cleanup |
| `cameraService.ts` | **functional** | preview, front/rear flip, cleanup, never auto-activates |
| `textToSpeechService.ts` | **functional** | speak/stop, voices, rate, graceful fallback |
| `notificationService.ts` | **functional** | banner/full-screen alerts, vibration, history |
| `activityService.ts` | **functional** | local, genuine-completed-actions-only records |
| `storageService.ts` | **functional** | namespaced localStorage with failure guards |
| `speechRecognitionService.ts` | **functional** | Web Speech API engine: interim/final segments, auto-recovery, pause/resume, language switching |
| `soundRecognitionService.ts` | **functional** | chunked capture, smoothing, cooldowns, events |
| `signRecognitionService.ts` | **functional** | Record & Translate via backend proxy; honest live-mode unavailability |
| `aiService.ts` | probe only | reads backend `/api/capabilities` |

### Internationalisation

`src/locales/{en,ms,zh}.json` with a dot-path lookup `t()`. The interface
language is deliberately separate from speech-recognition and TTS language
preferences (Settings exposes all three) because users mix them in practice
(e.g. Chinese UI, English captions).

### Accessibility architecture

- Text size: `data-text-size` on `<html>` drives a rem scale (1×/1.15×/1.3×).
- High contrast: `data-contrast="high"` swaps darker tokens.
- Reduced motion: honours both `prefers-reduced-motion` and a manual setting.
- All interactive targets ≥ 44 px; focus-visible outlines are global.
- Status is never colour-only (shape + text + sr-only state text).

## 3. Backend architecture

- Application factory (`create_app`) + Blueprint routing.
- Standardised envelopes: `{status, data}` / `{status, error:{message, code}}`.
- Unimplemented routes → `501 {status: "unavailable", error:{code:"NOT_IMPLEMENTED"}}`.
- CORS restricted to `FRONTEND_URL` + `CORS_EXTRA_ORIGINS`.
- Gemini service: REST-based (requests), env-keyed, timeout-guarded, with
  model listing and a minimal connectivity ping. `is_available()` verifies the
  configured model actually exists for the key instead of assuming.

## 4. Database (prepared, not yet required)

`database/migrations/001_initial_schema.sql` creates 12 tables with PKs, FKs,
timestamps, ownership columns and indexes. `002_rls_policies.sql` enables
row-level security with owner-only policies on every user-owned table, plus
parent-owned policies for transcript segments/summaries. Phase 1 runs in
guest mode with no anonymous writes.

## 5. Technical feasibility investigation (flagship modules)

### 5.1 HearHome (environmental sound)

**Model:** YAMNet (TensorFlow Hub, `yamnet/classification`), an AudioSet-trained
mobilenet taking 0.96 s mono waveforms at 16 kHz, outputting scores over 521
AudioSet classes.

- ✅ **Availability:** TFLite and TF-Hub versions exist and run on CPU. A
  TFLite build is ~4 MB, well within Render's free-tier memory.
- ✅ **Relevant classes:** doorbell, knock, phone ring, dog bark, timer/
  alarm, appliance hum, speech and music all exist among AudioSet classes —
  matching the planned categories.
- ✅ **Preprocessing:** decode to 16 kHz mono PCM; we will reuse the browser's
  `AudioContext` (48 kHz) and resample server-side with numpy/scipy.
- ✅ **Server vs browser (DECIDED, implemented):** **backend inference.**
  The backend owns the ML budget, avoids shipping TFJS to every client,
  and works on Safari/iOS. 1-second WebM/opus chunks from `MediaRecorder`
  go to `POST /api/audio/classify` (7–180 ms measured inference).
- ⚠️ **Latency:** batching at 1 s chunks gives ~1.5–2 s end-to-end detection
  latency — acceptable for a doorbell/knock assistant.
- ⚠️ **Limitations:** browsers throttle `getUserMedia` when the tab is
  backgrounded (especially mobile Safari/Chrome) — documented as a known
  limitation; a PWA with wake-lock API is the Phase 6 mitigation. YAMNet
  occasionally confuses similar sounds (knock vs speech) — we will require
  2-of-3 consecutive positives before notifying.

### 5.2 TalkTogether — implemented (Phase 3)

**Decision: browser Web Speech API as the primary provider.**

- ✅ Language support verified for `en-MY`, `en-US`, `ms-MY`, `zh-CN`.
- ✅ Interim results arrive in well under 300 ms — excellent for live captions.
- ✅ No credentials, no backend hosting, no per-minute cost.
- ⚠️ Browser support: Chrome/Edge full; Safari partial; **Firefox none**
  — the service reports unsupported honestly and the UI falls back to
  typed communication.
- ⚠️ **Code-switching limitation (documented, not solved):** the Web Speech
  API recognises one language per session; EN⇄MS⇄ZH mid-sentence mixing
  requires manual language switching. Whisper server-side remains the
  Phase 5 fallback (auto language detection per segment) for VoiceBridge.
- ⚠️ No speaker diarisation (Web Speech API cannot distinguish speakers) —
  captions are unlabelled; user-typed messages show "You". Documented in UI.
- ✅ Gemini Catch Me Up / Q&A implemented with strict grounding rules,
  JSON schema validation, prompt-injection guards and honest 503s when
  unconfigured. Detailed behaviour: `docs/talktogether.md`.
- ⚠️ **Blocker (environmental):** the development machine's Gemini API key
  is empty — AI features are fully implemented but report "needs
  GEMINI_API_KEY" until one is added to `backend/.env`.

### 5.3 SignBridge (ASL dictation — REVISED Phase 2)

Scope changed: the primary user signs **American Sign Language**, so
SignBridge is an experimental ASL message composition demo (video calling and
BIM removed). Current live recognition uses a local MediaPipe landmark pipeline
and Random Forest classifier for ASL fingerspelled A–Z, alongside browser-local
sample matching for personal signs. Gemini remains available for recorded
video frame recognition.
Historical provider research:
`docs/asl_provider_research.md`.

The provider comparisons below are historical and are not used by the app:

- ✅ **Sensifai SignTalk selected as primary Phase 4 provider** — verified
  public API (POST v1/run, 1–12 webcam frames per call), self-service
  keys, €0.05/call, 60 req/min, response includes translation + ASL
  gloss + timeline + confidence, privacy policy = volatile-only
  processing (no storage, no training). Blocker: latency unpublished.
- ⚠️ **Sign-Speak (secondary):** public React SDK and marketing REST
  endpoint exist, but real specs sit behind a signup wall, API pricing is
  unpublished and the privacy policy grants perpetual retention + training
  rights on submitted video. Only pursue after account verification.
- ✅ **Offline fallbacks verified:** HuggingFace `kaggle-asl-signs-1st-place`
  TFLite (MIT, 11 MB, 250 isolated signs) and Microsoft ASL Citizen
  (MIT code, ~2,700 isolated signs, archived repo) — dictionary mode,
  not conversational.
- ✅ **Google DeepMind SL2T is a verified dead end** — no public API or
  downloadable model (Pixel/Gboard feature only).
- Architecture: `signRecognitionService` now exposes a provider
  interface (initialise / startRecognition / onResult / stopRecognition)
  with an honest "not connected" default until Phase 4 wires Sensifai
  through a Flask proxy so keys stay server-side.

## 6. Risks and blockers carried forward

| # | Risk | Phase | Mitigation | Status |
| --- | --- | --- | --- | --- |
| R1 | ~~No pretrained BIM model~~ → ASL provider risk | 4 | Sensifai primary (verified API); offline TFLite fallback | mitigated by research |
| R2 | Browser mic throttling in background tabs | 2 | reflect interrupted state (done); Wake Lock Phase 6 | partially mitigated |
| R3 | YAMNet false positives on similar sounds | 2 | 2-chunk confirmation + cooldowns + tunable thresholds | implemented |
| R4 | Whisper CPU latency on free hosting tier | 3 | chunked streaming; upgrade tier if needed | open |
| R5 | Web Speech API unavailable (Firefox/Safari) | 3 | Whisper server fallback path | open |
| R6 | Render free-tier cold starts (TF model now loaded per process) | 6 | health-check pinger; keep-on-instance tier | open |
| R7 | 20 MB upload limits on serverless hosts | 5 | direct client→Supabase storage upload path | open |
| R8 | Sensifai latency unverified | 4 | measure with live key before UX commitment | open |

## 7. Decisions log

- Backend port default **8000** (macOS AirPlay occupies 5000).
- Gemini via REST `generativelanguage.googleapis.com` rather than the SDK —
  fewer dependencies for Phase 1; SDK can come with Phase 3.
- Activity and settings stay local (guest mode) until accounts exist —
  no anonymous writes to shared tables.
- Central module config drives the UI — one place to add a module.
- **Phase 2:** backend YAMNet inference over browser TFJS (one model load,
  Safari-safe, centralised thresholds); 1 s MediaRecorder chunk cadence.
- **Phase 2:** SignBridge revised to ASL dictation; video calling code
  removed; ASL provider abstraction prepared with Sensifai as Phase 4
  primary.
- **Phase 3:** Web Speech API as the speech provider (no backend hosting,
  live interim results); browser-processing flags are per-mode — echo
  cancellation ON for speech (feedback-loop prevention), OFF for
  environmental sound (HearHome).
- **Phase 3:** all Gemini conversation prompts treat transcripts as
  untrusted data, return strict JSON validated server-side, and
  distinguish confirmed decisions from proposals.
- **Phase 3:** `python-dotenv` finally wired into config (Phase 1
  oversight — `.env` was never loaded).
- **Phase 4 (updated):** Gemini handles recorded clips through locally sampled
  image-frame requests and live demo samples through image-frame requests. The client never holds the
  Gemini key. Full live ASL translation is not implemented.
