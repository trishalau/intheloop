# InTheLoop — Development Plan

## Phase overview

| Phase | Focus | Status |
| --- | --- | --- |
| 1 | Project foundation & application architecture | ✅ complete |
| 2 | HearHome environmental sound recognition | next |
| 3 | TalkTogether + SpeakForMe | planned |
| 4 | SignBridge sign recognition & accessible video calling | planned |
| 5 | VoiceBridge, ClearVisit & QueueSense | planned |
| 6 | Platform integration, accessibility refinement, deployment | planned |
| 7 | Real-user validation, bug fixing, hackathon submission | planned |

## Phase 1 — Foundation (complete)

Delivered: monorepo, seven module pages, responsive navigation, design system,
i18n (en/ms/zh), accessibility settings, mic + visualisation, camera preview,
TTS + phrases, audio upload validation, Flask backend with honest 501s,
Gemini service foundation, DB migrations, 49 passing tests, docs.

Deferred by design: all AI features, accounts, remote DB wiring.

## Phase 2 — HearHome

**Goal:** real environmental sound detection with visual notifications.

1. Add YAMNet (TFLite) to the backend: `tensorflow-hub`/`tfio` decode +
   16 kHz resample + inference in `app/services/sound_service.py`.
2. `POST /api/audio/classify` accepting 1-second WebM/opus chunks from
   `MediaRecorder`; returns top-k AudioSet labels + confidence.
3. Frontend `soundRecognitionService`: chunked recorder over the shared
   `audioService` stream; 2-of-3 consecutive positive rule; debounce.
4. Map AudioSet labels to the eight user-facing categories; preference
   filtering; notification via `notificationService` (visual + vibration).
5. Sound event history (local in guest mode), activity records.
6. Tests: synthetic WAV fixtures through the classifier; permission-denied
   and unsupported-browser paths.

**Risks:** YAMNet false positives (mitigate with repetition rule), browser
background throttling (document; wake lock in Phase 6).

## Phase 3 — TalkTogether + SpeakForMe

1. `speechRecognitionService`: Web Speech API live captions (Chrome/Edge)
   with interim results; language switching; reconnect handling.
2. Backend Whisper fallback: chunk upload → `POST /api/speech/transcribe`.
3. Gemini endpoints: `/conversations/summarise`, `/catch-up`, `/ask`
   (structured JSON: topic, key points, decisions, questions, dates, actions).
4. Transcript store with timestamps; important-info highlighting
   (names, questions, dates); speaker labels.
5. SpeakForMe: spoken-response transcription area, phrase translation.
6. Tests: mocked Web Speech events; Gemini contract tests with recorded
   fixtures (no live key in CI).

## Phase 4 — SignBridge

1. BIM dataset decision point: source a licensed corpus, or proceed with the
   consent-based personalised vocabulary fallback (documented in
   architecture.md §5.3). Do NOT use ASL data relabelled as BIM.
2. MediaPipe Holistic landmarks (browser, WASM) → sequence model
   (TensorFlow.js) for isolated signs.
3. `POST /api/signs/recognise` for server-side inference variant.
4. LiveKit tokens via `POST /api/video/token`; 1:1 calls with shared caption
   channels; text chat already functional from Phase 1.
5. Manual correction UI + personalised vocabulary training flow.

## Phase 5 — VoiceBridge + ClearVisit + QueueSense

1. `POST /api/voice-messages/process`: upload (validated, 20 MB cap) →
   Whisper transcription → language detection → Gemini translation, summary,
   important info, suggested replies.
2. ClearVisit: pre/during/post flows wired to captions + Gemini summaries,
   follow-up date and action-item extraction; local persistence; optional OCR.
3. QueueSense: live announcement transcription (Whisper), deterministic
   number + counter extraction, matching, full-screen alert + vibration.

## Phase 6 — Integration & deployment

1. Supabase wiring (accounts optional): apply migrations, RLS, activity sync.
2. Vercel (frontend) + Render (backend) deployment, env management, CORS for
   production origins.
3. Accessibility audit round (screen reader, keyboard-only, contrast re-check
   in high contrast mode), PWA manifest + wake lock for background listening.
4. Performance pass on dashboard and captions rendering.

## Phase 7 — Validation & submission

1. Real-user testing with deaf participants (consent + recording rules).
2. Bug triage from user sessions; copy/terminology simplification.
3. Demo data policy: no fabricated activity in production build.
4. Final submission: deployed URL, video, documentation.

## Definition of done (per phase)

- Features work on a real device (mic/camera tested manually and noted).
- No fake AI output anywhere; unavailable features say so.
- Automated tests green; production build green.
- `docs/` updated with new findings and risks.
