# SpeakForMe (Phase 3)

Two-way communication for deaf users talking with hearing people who
don't know sign language.

## The three modes

### Mode A — Speak a Message

- Large editable text area (the primary interaction).
- **Speak** (large button), Stop speaking, Copy, and **Show large**
  (full-screen communication card).
- Voice language selector (display only — voice/speed live in Settings).
- Optional **writing help** via `/api/communication/rewrite` (Gemini):
  Improve / Make clearer / Make polite / Shorten. The rewritten message
  is always shown **before** replacing the original — never spoken
  automatically without user confirmation.

### Mode B — Two-Way Conversation

Single-device conversation between the deaf user and a hearing person:

1. The user types a message and presses Enter (or "Speak & send").
2. The app speaks it aloud (text-to-speech).
3. The hearing person replies verbally.
4. The shared speech recognition engine transcribes the reply as a
   caption bubble.
5. Repeat.

- Timestamped conversation bubbles; user messages in purple ("You"),
  partner transcriptions in white ("Them"), interim text in italics.
- Listening controls (start / pause / stop) with honest status.
- **Echo-loop prevention**: recognition pauses while the app's own
  text-to-speech plays, then resumes — the app never transcribes its
  own voice back into the conversation.
- Reuses `speechRecognitionService` — the same engine as TalkTogether,
  not a separate pipeline. On unsupported browsers (Firefox), the mode
  degrades to typed-only communication with a clear notice.

### Mode C — Quick Phrases

- Six preset categories (general, shopping, restaurants, appointments,
  transportation, deliveries) with the spec's phrase lists, fully
  translated into English, Bahasa Melayu and Mandarin.
- **Personal phrases**: create, edit inline, delete; stored in the
  local phrase library (localStorage, non-sensitive by design).
- **Favourites**: star any phrase; a favourites filter makes them
  reachable in one tap.
- **Search** across all phrases.
- Every phrase has: **Speak**, **Copy**, **Show large** (full-screen),
  **favourite** toggle.

## Full-screen communication cards

The important no-tech fallback for noisy environments or devices
without voices:

- Very large text (three adjustable sizes: large / extra large / huge).
- High contrast, minimal distraction, plain white background.
- Works without text-to-speech and without any AI connection.
- Clear exit control; landscape-friendly layout.

## Text-to-speech

Browser Speech Synthesis API via the shared `textToSpeechService`:

- Speak / stop, voice selection, speed, language.
- Voices load asynchronously in some browsers — the service subscribes
  to `voiceschanged` and re-renders when they arrive.
- Missing voices for a language: the user is told plainly
  ("Text-to-speech is not supported in this browser. Copy and
  full-screen display still work.") and full-screen cards remain
  available.
- Overlapping speech requests are prevented (cancel-before-speak).

## Privacy

- Typed messages and phrase library stay in browser storage only.
- The writing-help feature sends the typed message to Gemini **only on
  explicit button press**, and only shows the result for confirmation.
- No conversation content is stored server-side; activity records log
  only "message spoken" metadata.

## Honest unavailability

Core SpeakForMe (typing, TTS, phrases, full-screen cards) works fully
without any AI connection. Writing help shows "needs a Gemini API key
configured on the server" when unconfigured — never a fabricated
rewrite.

## Test results

- Automated: 52 frontend tests pass, covering the speech service
  (unsupported-browser behaviour, language validation, safe stop) and
  TTS support detection. Full conversation-loop tests with a real
  microphone and speaker are manual-device tests.
- Manual scenarios ready at `/speak-for-me`: type→speak, two-way loop
  with a partner, phrase CRUD, favourites persistence across reload,
  full-screen card sizing.
