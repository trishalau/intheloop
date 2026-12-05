# Testing Summary

## Automated (all executed and passing)

- **Backend: 94 tests** (pytest)
  - YAMNet inference (real model, 12), sound API (9), conversation AI
    routes (33), ASL routes (10), Phase 5 routes (16: voice/
    appointments/assistant validation + honest 503s), health/CORS/
    stubs (14).
- **Frontend: 74 tests** (vitest)
  - Routing across all pages, settings persistence, i18n switching,
    notifications (banner/fullscreen), speech service, highlighting,
    queue matching (20), services.
- **Type-check, lint (0 errors), production build** — clean.

## Live verification (executed during development)

- Gemini generation + model fallback chain (real key).
- Gemini **audio** transcription — real 200 + transcript.
- Catch Me Up / Ask grounded answers (family-plans scenario:
  proposals kept out of decisions; unanswerable → "does not mention").
- Appointment summary medical-safety checks (hedged language
  preserved, ambiguous follow-up → "please confirm").
- Loop Assistant live answer with activity context.
- HearHome E2E: 24 chunks/min classified via real HTTP; WebM/Opus
  decode via PyAV; garbage audio → honest 400.
- Queue matching parser verified against 20 deterministic cases.

## Real-device / real-user (pending — Phase 7)

- Live microphone conversations (TalkTogether scenarios 1–6).
- Physical sound-source HearHome tests (doorbell, knock, dog, water).
- QueueSense with real PA announcements.
- ASL signing with the intended user.
- VoiceBridge with real WhatsApp voice notes.

## Known gaps

- Speech recognition browser support: Chrome/Edge full, Safari partial,
  Firefox none (typed fallback everywhere).
- Silence-hallucination: Gemini may transcribe faint noise as speech;
  prompt hardened but a provider-side limitation.
- Whisper fallback for uploaded audio not implemented (Gemini covers it).
