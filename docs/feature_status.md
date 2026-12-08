# Feature Status (Phase 5–6 completion)

Legend: ✅ functional & verified · 🧪 functional, needs real-device/multi-user testing ·
⏸ unavailable (credentials) · ❌ not implemented

## Modules

| Feature | Status | Notes |
| --- | --- | --- |
| **HearHome** sound recognition | ✅ | Browser-side TensorFlow.js YAMNet, local audio processing, 15 categories, notifications, history and preferences. First visit downloads the static model; later visits use the browser cache. |
| **TalkTogether** live captions | ✅ | Web Speech API, EN/MS/ZH/Cantonese + Mix (Gemini live auto-detect). Chrome/Edge; Firefox typed-only. |
| TalkTogether Catch Me Up / Ask | ✅ | Gemini, grounded, verified live with the real key. |
| **SignBridge Quick Gestures** | 🧪 | Pretrained MediaPipe Gesture Recognizer; seven gesture shortcuts with confidence filtering, stability checks and phrase confirmation. Needs live-device camera testing. |
| **SignBridge My Signs** | 🧪 | Personal gesture examples and phrase labels are matched locally in the browser. |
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
| Deployment config (Vercel Services + PWA) | ✅ prepared |
| Live public deployment | ⏳ set project root and Services framework (see docs/deployment.md) |

## Credentials required

- `GEMINI_API_KEY` — set on dev machine; needed in Vercel for the
  deployed AI features.
- `SIGN_SPEAK_API_KEY` — empty (unused by the current architecture).
