# Feature Status (Phase 5–6 completion)

Legend: ✅ functional & verified · 🧪 functional, needs real-device/multi-user testing ·
⏸ unavailable (credentials) · ❌ not implemented

## Modules

| Feature | Status | Notes |
| --- | --- | --- |
| **HearHome** sound recognition | ✅ | YAMNet backend inference, 15 categories, notifications, history, preferences. Live E2E verified (24 chunks/min, real audio). Threshold tuning ongoing. |
| **TalkTogether** live captions | ✅ | Web Speech API, EN/MS/ZH/Cantonese + Mix (Gemini live auto-detect). Chrome/Edge; Firefox typed-only. |
| TalkTogether Catch Me Up / Ask | ✅ | Gemini, grounded, verified live with the real key. |
| **SignBridge** fingerspelling (A–Z) | ✅ | Local Random Forest model trained on public ASL alphabet photos, with MediaPipe landmarks — works offline, no key. |
| SignBridge frame recognition | ✅ | Gemini sampled-frames mode (needs `GEMINI_API_KEY`). |
| SignBridge live ASL streaming | ❌ | Requires provider client-key architecture; documented. |
| **SpeakForMe** TTS + phrases | ✅ | Three modes, phrase library, full-screen cards. |
| **VoiceBridge** transcription | ✅ | Gemini audio input — verified live (real transcript). Prompt hardened against silence hallucination. |
| VoiceBridge analysis + replies | ✅ | Structured analysis, 3 reply drafts, translation. |
| **ClearVisit** 3 stages | ✅ | Before/During/After; live summary verified live with medical-safety checks (hedging preserved, "please confirm" on ambiguous dates). |
| **QueueSense** matching | ✅ | Deterministic matcher, 20 unit tests (EN/MS/ZH spoken numbers, prefix/substring safety, counters). |
| QueueSense live announcements | 🧪 | Reuses speech engine; needs real PA-announcement testing on device. |
| **Loop Assistant** | ✅ | Grounded chat over activity records; verified live. |

## Infrastructure

| Item | Status |
| --- | --- |
| Responsive UI + i18n (EN/MS/ZH) | ✅ |
| Accessibility settings (text size, contrast, motion) | ✅ |
| Activity timeline (all modules) | ✅ |
| Backend health/capabilities | ✅ honest reporting |
| Production build (frontend + backend) | ✅ |
| Deployment configs (Render + Vercel + PWA) | ✅ ready |
| Live public deployment | ⏳ needs manual hosting signup (see docs/deployment.md) |
| Supabase accounts/DB | ❌ deferred — guest/local-storage mode (by design) |

## Credentials required

- `GEMINI_API_KEY` — SET on dev machine; needed in Render for the
  deployed AI features.
- `SIGN_SPEAK_API_KEY` — empty (unused by the current architecture).
