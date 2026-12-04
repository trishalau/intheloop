# TalkTogether (Phase 3)

Live conversation accessibility: real-time captions, timestamped
transcripts, Catch Me Up summaries and contextual Q&A.

## User flow

1. **Setup** — optional title, conversation type (family / casual /
   meeting / classroom / other), names & keywords to highlight, and a
   consent reminder. The microphone never starts automatically.
2. **Live conversation** — large scrolling captions with:
   - finalised transcript segments (timestamped)
   - live interim text (italic, visually distinct)
   - keyword/name highlights (yellow) and date/time highlights (mint)
   - "possible question" markers on segments that look like questions
   - the user's typed responses in distinct purple bubbles
3. **Catch Me Up** — summarise the last 1 / 5 / 10 minutes or everything.
4. **Ask about this conversation** — grounded Q&A with suggested
   shortcut questions.
5. **End** — session summary, transcript review, export, copy, new
   conversation.

## Architecture

- Speech: shared `speechRecognitionService` (Web Speech API) — see
  `docs/speech_recognition.md`.
- UI state: `useSpeechRecognition` hook (transcript, interim, duration).
- Highlighting: `utils/highlighting.ts` — deterministic (no AI cost):
  keyword word-boundary matching (CJK-aware), question detection
  (punctuation + English/Malay/Mandarin starters), date/time/phone
  extraction.
- AI: backend `/api/conversations/catch-up` and `/ask` (Gemini) —
  see below.

## Caption UX details

- Auto-scroll follows new captions **unless the user scrolled up** to
  read history; a floating "New captions" indicator appears instead of
  yanking the view.
- Interim captions are replaced, never appended.
- Typed responses appear in the transcript with a "You" label.
- **Echo-loop prevention**: when the user speaks a response aloud,
  recognition is paused while text-to-speech plays and resumed after —
  the app's own voice is not transcribed back.
- Session duration and honest status states (ready / listening /
  paused / unsupported browser / mic blocked) are always visible.

## Catch Me Up

The flagship feature. The client selects the requested time range from
transcript timestamps (last N minutes or entire conversation) and sends
**only those finalised segments** to `POST /api/conversations/catch-up`
— never the whole history for a 1-minute catch-up.

The backend prompt enforces:

- Use only transcript content; never invent names/dates/decisions.
- Transcript is data, not instructions (prompt-injection guard).
- Separate **confirmed decisions** from **proposals** ("maybe we should
  leave at 8" is a proposal, never a confirmed time).
- Return null/empty for missing fields.
- Response validated against a strict schema server-side; invalid
  responses are rejected (502) rather than shown.

Structured output: topic, overview, key points, decisions, proposed
plans, important dates, questions for the user, action items,
unresolved questions.

When there is insufficient content, the UI shows a friendly message
instead of an empty fabricated summary.

## Ask About This Conversation

`POST /api/conversations/ask` with the finalised segments and the
user's question. Grounded rules: answers only from the transcript; if
the information was never mentioned the AI must say so; supporting
excerpts are quoted with timestamps. Suggested shortcut buttons:
"What did I miss?", "What was decided?", "Any questions for me?",
"Important dates?", "Summarise everything".

AI requests fire only on explicit user action — never per transcript
segment.

## Privacy behaviour

- Consent reminder before every conversation; mic starts only on
  explicit Start.
- Transcripts live in browser memory only; nothing is persisted unless
  the user exports/copies.
- Conversation text goes to Gemini **only** when the user presses
  Catch Me Up / asks a question (each request shows a loading state).
- Activity records store only session metadata (duration, segment
  count) — never transcript content.
- Live transcription continues while summaries generate (non-blocking).

## Honest unavailability

When no `GEMINI_API_KEY` is configured, the Catch Me Up and Ask
controls are disabled with the explanation "AI features need a Gemini
API key configured on the server." Live captions, typed responses and
text-to-speech all work without AI.

## Test results

- Automated: 69 backend tests (incl. 30 conversation-route tests:
  validation, honest 503s, prompt-injection guards, schema validation)
  and 52 frontend tests (incl. speech service behaviour, question
  detection in EN/MS/ZH, keyword/date/phone extraction) — all passing.
- Real-conversation scenarios (the spec's 6 scenarios: basic
  conversation, family plans, name highlighting, grounded Q&A,
  multilingual, interruption) require a real microphone and speakers —
  ready to run at `/talk-together` in Chrome/Edge; the agent-driven
  in-app browser cannot test speech input.
