# intheloop.

**Everyone deserves to be in the loop.**

Making sound visible, conversations inclusive and communication accessible.

> Built for the ILMUcode: Jom Bina 2026 one-week build challenge.

---

## Problem statement

Deaf and hard-of-hearing individuals — particularly within the Malaysian community — face daily barriers that hearing people rarely notice: a doorbell nobody answers, a family joke everyone laughs at except you, a clinic consultation that moves too fast to follow, a queue number called over a PA system, a voice note left unanswered in a group chat.

Existing tools are fragmented, technical and rarely multilingual. InTheLoop brings them together into one warm, accessible companion.

## Project objectives

- Enable deaf individuals to understand their surroundings.
- Help users participate in family and group conversations.
- Bridge communication gaps between deaf and hearing individuals.
- Compose messages through American Sign Language dictation instead of typing.
- Promote independence in everyday activities.
- Provide an intuitive, accessible and multilingual user experience.

## Target users

- Deaf and hard-of-hearing individuals (primary), especially in Malaysia.
- Their families, friends and colleagues who communicate with them.
- Anyone needing captions in meetings, appointments or public spaces.

## The seven modules

| Module | Purpose | Phase |
| --- | --- | --- |
| **HearHome** | Environmental sound awareness — make sounds around you visible | 2 |
| **TalkTogether** | Inclusive conversations with live captions and AI summaries | 3 ✅ |
| **SignBridge** | ASL dictation — record signing video, get English text, compose and share messages | 4 ✅ |
| **SpeakForMe** | Two-way communication: type-to-speech with quick phrases | 3 ✅ |
| **VoiceBridge** | Understand voice messages: transcription, translation, summaries | 5 |
| **ClearVisit** | Navigate appointments with accessible communication | 5 |
| **QueueSense** | Follow spoken queue numbers and public announcements | 5 |

## Technology stack

- **Frontend:** React 19, TypeScript 7, Vite 8, Tailwind CSS 4, React Router 7, Lucide icons, Vitest + Testing Library, PWA-ready architecture.
- **Backend:** Python 3.11+, Flask 3.1, Flask-CORS, Requests, Pytest.
- **Database (planned):** Supabase PostgreSQL with row-level security.
- **Deployment (planned):** Vercel (frontend), Render or compatible (backend), Supabase (database).

## Architecture overview

See [`docs/architecture.md`](docs/architecture.md) for the full picture. In short:

- A clean monorepo: `frontend/` (React SPA) and `backend/` (Flask API) plus `database/` (SQL migrations) and `docs/`.
- One shared frontend service layer (`src/services/`) owns microphone, camera, speech, notification, storage and API access — modules never duplicate that logic or compete for devices.
- A central module registry (`src/config/modules.ts`) is the single source of truth for module names, icons, colours, routes and feature availability.
- The backend uses the application factory pattern with Blueprint routing, standardised JSON envelopes and honest 501 responses for unimplemented features.

## Directory structure

```text
intheloop/
├── frontend/            React + TypeScript + Vite app
├── backend/             Flask API
│   ├── app/
│   │   ├── routes/      health, capabilities, future stubs
│   │   ├── services/    Gemini integration
│   │   ├── utils/       responses, validators
│   │   └── config.py    environment-based configuration
│   ├── tests/           pytest suite
│   └── run.py           dev entry point
├── database/migrations/ Supabase-compatible PostgreSQL SQL
└── docs/                architecture, API reference, dev plan
```

## Local installation

Requirements: Node.js 20+ and Python 3.11+.

```bash
# 1. Frontend
cd frontend
npm install
cp .env.example .env        # optional: adjust VITE_API_BASE_URL

# 2. Backend (separate terminal)
cd backend
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env        # optional: add GEMINI_API_KEY later

# 3. Run
npm run dev                 # frontend → http://localhost:5173
python run.py               # backend  → http://localhost:8000
```

> On macOS, port 5000 is commonly taken by AirPlay Receiver, so the backend defaults to **8000**. Change it with the `PORT` environment variable.

## Environment configuration

| Variable | Where | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | frontend | Backend base URL (default `http://localhost:8000`) |
| `APP_ENV` | backend | `development` / `test` / `production` |
| `PORT` | backend | Listen port (default 8000) |
| `SECRET_KEY` | backend | Set a random value in production |
| `GEMINI_API_KEY` | backend | Enables AI features: Catch Me Up, Q&A, translation, writing help |
| `GEMINI_MODEL` | backend | Defaults to `gemini-4-hydrogen (with automatic fallback to 4-neon / 2.5-flash)` |
| `FRONTEND_URL` | backend | Allowed CORS origin |
| `SUPABASE_*` | backend | Unused so far; backend starts without them |
| `SIGN_SPEAK_API_KEY` | backend | ASL recognition (Record & Translate) — get a key at client.sign-speak.com |

Never commit real credentials. `.env` files are gitignored.

## Optional database setup

Phases 1–2 run fully without a remote database (guest mode, local storage only). When you are ready:

1. Create a project at [supabase.com](https://supabase.com).
2. Run `database/migrations/001_initial_schema.sql`, then `002_rls_policies.sql` in the SQL editor.
3. Fill `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env`.

## Current implementation status (Phase 3)

**Working today:**

- Responsive dashboard, desktop sidebar + mobile bottom nav, all seven module pages.
- Functional accessibility settings (text size, high contrast, reduced motion) applied app-wide and persisted.
- Full internationalisation: English, Bahasa Melayu, Mandarin.
- **TalkTogether — live conversation accessibility:** real-time captions with selectable English (US), Bahasa Melayu, Mandarin and Cantonese recognition locales (browser Web Speech API; browser support varies), plus Mix mode using Gemini Live Transcribe for automatic English/Malay/Mandarin/Cantonese detection and code-switching. Mix streams microphone audio to Gemini; timestamped transcripts, manually assigned speaker labels, keyword/name highlighting, question and date detection, typed responses spoken aloud, Catch Me Up summaries and grounded Q&A via Gemini (needs `GEMINI_API_KEY`), transcript export.
- **SpeakForMe — three communication modes:** Speak a Message (TTS + writing help + full-screen cards), Two-Way Conversation (typed messages spoken, verbal replies transcribed live on one device), Quick Phrases (6 preset categories + personal phrase library with search, favourites, editing — EN/MS/ZH).
- **HearHome — real environmental sound recognition:** live microphone → 1-second chunks → backend YAMNet inference → 15 sound categories (doorbell, knocking, phone, alarm, dog, cat, water, speech…) → accessible visual notifications with vibration, sound history, and per-category enable/disable preferences. Confidence filtering, temporal smoothing and duplicate suppression included.
- **SignBridge — ASL recognition (Record & Translate):** camera + framing guidance, record a signing video (≤60 s) or upload one, proxy to the Sign-Speak ASL provider via the backend, recognised text flows into a full message composer (edit / undo / remove-last / copy / speak / share / full-screen card / translation / AI improve). Live streaming mode documented as not implemented (client-key architecture). Recognition honestly unavailable until `SIGN_SPEAK_API_KEY` is configured.
- Browser text-to-speech, preset phrases with copy + speak, full-screen display (SpeakForMe, dashboard).
- Audio file selection with type/size validation (VoiceBridge).
- Appointment notes/questions with local persistence (ClearVisit).
- Local activity history — genuine completed actions only.
- Flask backend: health/config/capabilities endpoints, `POST /api/audio/classify` (real YAMNet inference, in-memory WebM/opus decoding via PyAV), honest 501s for future routes, Gemini service foundation.
- 54 frontend tests and 82 backend tests, all passing; production build succeeds.

**Not yet implemented (clearly labelled in the UI):** live ASL streaming, voice message processing, queue matching. AI features need `GEMINI_API_KEY`; ASL recognition needs `SIGN_SPEAK_API_KEY` (see docs/signbridge.md) — everything else works without either.

## Known limitations

- Guest mode only: no accounts; all data stays in browser localStorage.
- Live speech recognition is Chrome/Edge (Safari partial, Firefox unsupported) — typed fallback everywhere. Firefox users get typed-only communication.
- No speaker diarisation: captions are unlabelled (documented in the UI); only the user's typed messages are labelled.
- Mix mode requires a configured `GEMINI_API_KEY` and an internet connection. Gemini Live Transcribe supports multilingual code-switching; single-language choices continue to use the browser Web Speech API.
- YAMNet confidence thresholds are starting points — tune with real household sounds.
- Browser background listening for HearHome is throttled on mobile; the UI reflects the interrupted state.
- ASL recognition is not connected until Phase 4; Sensifai latency is unverified (see docs/asl_provider_research.md).
- No offline capability yet beyond what the browser caches.

## Development roadmap

1. **Phase 1 — Project foundation and architecture** ✅
2. **Phase 2 — HearHome environmental sound recognition + SignBridge ASL revision** ✅
3. **Phase 3 — TalkTogether and SpeakForMe** ✅
4. **Phase 4 — SignBridge ASL recognition** ✅ (current)
3. **Phase 3 — TalkTogether and SpeakForMe** (live captions, AI summaries, TTS polish)
4. **Phase 4 — SignBridge** (conversational ASL recognition via an external provider — see docs/asl_provider_research.md)
5. **Phase 5 — VoiceBridge, ClearVisit and QueueSense**
6. **Phase 6 — Platform integration, accessibility refinement, deployment**
7. **Phase 7 — Real-user validation, bug fixing, hackathon submission**

Details in [`docs/development_plan.md`](docs/development_plan.md).

## Brand

- **Name:** InTheLoop · **Wordmark:** intheloop.
- **Tagline:** Everyone deserves to be in the loop.
- **Logo:** two interconnected loops — sound meeting connection.
- **Colours:** white base with pastel lavender, yellow, mint, blue and pink accents; deep purple `#7250A8` as primary.
