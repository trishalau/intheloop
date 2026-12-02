# InTheLoop — Development Plan

## Phase overview

| Phase | Focus | Status |
| --- | --- | --- |
| 1 | Project foundation & application architecture | ✅ complete |
| 2 | HearHome sound recognition + SignBridge ASL revision | ✅ complete |
| 3 | TalkTogether + SpeakForMe | planned |
| 4 | SignBridge ASL dictation via external provider | planned |
| 5 | VoiceBridge, ClearVisit & QueueSense | planned |
| 6 | Platform integration, accessibility refinement, deployment | planned |
| 7 | Real-user validation, bug fixing, hackathon submission | planned |

## Phase 1 — Foundation (complete)

Delivered: monorepo, seven module pages, responsive navigation, design system,
i18n (en/ms/zh), accessibility settings, mic + visualisation, camera preview,
TTS + phrases, audio upload validation, Flask backend with honest 501s,
Gemini service foundation, DB migrations, 49 passing tests, docs.

Deferred by design: all AI features, accounts, remote DB wiring.

## Phase 2 — HearHome + SignBridge revision (complete)

**Delivered:**
- Backend YAMNet service (TensorFlow Hub, model cached in
  `ml_models/sound/`, loaded once per process) with label→category
  mapping for 15 categories, honest 503s and decode validation.
- `POST /api/audio/classify` with WAV + WebM/opus decoding.
- Frontend pipeline: 1 s MediaRecorder chunks → classification →
  confidence filter (0.20) → 2-chunk confirmation (0.35 moving average)
  → per-category cooldowns → notifications + history + activity records.
- HearHome UI: full monitoring controls with honest status states
  (ready/listening/paused/model loading/mic denied/model unavailable/
  network interrupted), live audio visualiser, latest-detection card,
  filterable history with delete/clear, category preference panel with
  full-screen-alert selection.
- SignBridge revised to ASL dictation: camera + framing guide, message
  composition (edit/remove-last/copy/speak/share), ASL provider
  abstraction, video calling and BIM references removed.
- ASL research: Sensifai SignTalk selected as Phase 4 primary
  (docs/asl_provider_research.md).
- 19 real-inference backend tests + 26 frontend tests, all green.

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

1. Register a Sensifai account, obtain an API key, measure real latency.
2. Implement `SensifaiProvider` behind `POST /api/signs/recognise`
   (Flask proxy; key stays server-side; consent flag required).
3. Frontend: webcam frame capture on a clip loop; wire interim/final
   results into the message composition UI built in Phase 2.
4. Evaluate Sign-Speak as a streaming alternative only if its account/
   licensing blockers are resolved (see asl_provider_research.md).
5. Offline dictionary fallback (HuggingFace kaggle-asl-signs TFLite) if
   the API path fails.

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
