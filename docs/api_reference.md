# InTheLoop — API Reference

Base URL (local development): `http://localhost:8000`

All responses are JSON.

**Success envelope**

```json
{ "status": "ok", "data": { ... } }
```

**Error envelope**

```json
{ "status": "error", "error": { "message": "...", "code": "..." } }
```

**Not-implemented envelope (all future routes)**

```json
{ "status": "unavailable", "error": { "code": "NOT_IMPLEMENTED", "message": "'...' is not implemented yet. Planned for Phase N." } }
```

CORS: only origins configured via `FRONTEND_URL` / `CORS_EXTRA_ORIGINS` are
allowed. No authentication in Phase 1 (guest mode).

---

## Implemented (Phase 1)

### `GET /api/health`

Liveness probe.

```json
{
  "status": "ok",
  "data": {
    "status": "ok",
    "environment": "development",
    "version": "0.1.0",
    "time": "2026-12-01T08:06:10Z"
  }
}
```

### `GET /api/config`

Non-secret runtime configuration. Never returns keys.

```json
{
  "status": "ok",
  "data": {
    "appName": "intheloop.",
    "apiVersion": "0.1.0",
    "environment": "development",
    "geminiModel": "gemini-4-hydrogen",
    "corsOrigins": ["http://localhost:5173"]
  }
}
```

### `GET /api/capabilities`

Reports **actual** availability: Gemini key presence, database connectivity
and per-feature implementation flags. Clients must treat `false` as
"feature unavailable" and never fabricate results client-side.

```json
{
  "status": "ok",
  "data": {
    "gemini": false,
    "database": false,
    "features": {
      "audio_classify": false,
      "speech_transcribe": false,
      "conversation_summarise": false,
      "conversation_catch_up": false,
      "conversation_ask": false,
      "voice_message_process": false,
      "appointment_summarise": false,
      "queue_match": false,
      "sign_recognise": false,
      "video_token": false,
      "activity_store": false,
      "settings_store": false
    }
  }
}
```

---

## Implemented (Phase 2)

### `POST /api/audio/classify`

Real YAMNet environmental sound classification (HearHome).

**Request:** `multipart/form-data` with:
- `file` — audio chunk (WebM/opus from MediaRecorder, or WAV/MP3/M4A/OGG; ≤20 MB)
- `min_score` (optional, form field) — confidence threshold override, 0–1, default 0.20; doorbell and knock use peak-frame thresholds of 0.12 unless overridden

**Response:**

```json
{
  "status": "ok",
  "data": {
    "model": "yamnet",
    "available": true,
    "inference_ms": 12.4,
    "sample_rate": 16000,
    "samples": 16000,
    "detected": [
      { "category": "phone", "score": 0.83, "hint": "A phone may be ringing." }
    ],
    "top_labels": [
      { "label": "Telephone", "score": 0.99 }
    ],
    "min_score": 0.2
  }
}
```

`detected` categories: doorbell, knock, phone, alarm, microwave,
appliance, water, speech, laughter, baby_crying, dog, cat,
vehicle_horn, rain, music. Scores are model scores, not probabilities
of correctness. `GET /api/capabilities` now includes a
`sound_model` object (`available`, `classes`, `categories`).

**Errors:** 400 (no file / bad type / decode failure —
`AUDIO_DECODE_FAILED`), 413 (too large), 503 (`MODEL_UNAVAILABLE`).

---

## Implemented (Phase 3) — conversation AI

All routes validate input strictly (segment structure, language codes,
question/message length, array sizes) and return the standard envelopes.
When Gemini is not configured (`GEMINI_API_KEY` empty), every route
returns an honest **503 `AI_UNAVAILABLE`** — never fabricated content.

### `POST /api/conversations/summarise`

Body: `{ segments: TranscriptSegment[], outputLanguage?: "en"|"ms"|"zh" }`
→ `{ data: { summary: SummarySchema } }`

Structured summary: topic, overview, key_points, decisions,
proposed_plans, important_dates, questions_for_user, action_items,
unresolved_questions, source_segment_ids. Prompts enforce: transcript
only, no invention, decisions ≠ proposals, `{insufficient: true}` when
content is too thin.

### `POST /api/conversations/catch-up`

Body: `{ segments, sinceMs?: number, outputLanguage? }` — `sinceMs`
filters to segments at/after that session-relative timestamp, so only
the requested range is sent to Gemini.

### `POST /api/conversations/ask`

Body: `{ segments, question (≤500 chars), outputLanguage? }`
→ `{ data: { answer: { answer, found, supporting_excerpts[] } } }`

Answers are grounded in the transcript; `found: false` + "The
conversation does not mention this." when the answer isn't present.

### `POST /api/translate`

Body: `{ texts: string[] (≤50), outputLanguage }`
→ `{ data: { translations: string[] } }` (batch; originals preserved).

### `POST /api/communication/rewrite`

Body: `{ message (≤1000 chars), mode: "improve"|"clearer"|"polite"|"shorten" }`
→ `{ data: { message } }` (SpeakForMe writing help).

**Shared limits:** ≤500 segments per request, ≤2000 chars per segment.
**Errors:** 400 validation, 502 `AI_INVALID_RESPONSE`/`AI_REQUEST_FAILED`,
503 `AI_UNAVAILABLE`.

---

## Implemented (Phase 4) — ASL recognition

### `POST /api/signs/recognise-letter`

Local A–Z fingerspelling prediction from 21 MediaPipe hand landmarks. The
backend returns `letter` (null when confidence is below 0.6), `bestGuess`,
`confidence`, `threshold` and the top three class probabilities. Optional
`imageWidth` and `imageHeight` preserve the training camera geometry. Requests
contain landmarks only; the route does not save or log them. The A–Z model and
license attribution are in `backend/ml_models/asl_letters/`.

### `GET /api/signs/capabilities`

Honest Gemini availability: `{ available, provider, model, modes:
{ recorded_video, live_streaming }, gemini_live, error }`. Both recorded-video
and sampled-frame modes require `GEMINI_API_KEY`. `live_streaming` remains
false because the webcam demo sends sampled images rather than a continuous
video stream.

### `POST /api/signs/recognise-frames`

JSON body: `{ frames: [base64Jpeg, ...] }` (1–16 ordered frames, each ≤700 KB).
The browser samples and downsizes frames from the recording locally; only those
frames are sent to the backend and Gemini →
`{ data: { provider: "gemini", model, segments: [{ text, startTimeSec,
endTimeSec, confidence, finished }] } }`.

**Errors:** 400 (invalid frame list or image), 502 `ASL_PROVIDER_ERROR`,
503 `ASL_UNAVAILABLE` (Gemini key missing).
Returns short English glosses for clear signs and individual tokens for
fingerspelled letters A–Z; uncertain signs are omitted rather than guessed.

### `POST /api/signs/gemini-live`

JSON body: `{ frames: [base64Jpeg, ...] }` (1–4 ordered frames, each ≤700 KB).
The backend sends the images to Gemini Flash-Lite and returns
`{ data: { provider: "gemini", label, newSign } }`, where `label` is a
fingerspelled letter, a short English gloss for a clear sign, or UNCERTAIN.
`newSign` helps avoid repeating a held pose and allows a deliberately re-formed
same letter. This is an experimental recognition demo and uses the server-side
`GEMINI_API_KEY`.

**Errors:** 400 invalid frame input, 502 `ASL_PROVIDER_ERROR`, 503
`ASL_UNAVAILABLE` (no Gemini key configured). Unclear signs return
`UNCERTAIN`, never a fabricated phrase. Rate limits, unavailable model access,
and timeouts return separate messages.

---

## Prepared stubs (return 501 until their phase)

| Endpoint | Method | Feature | Phase |
| --- | --- | --- | --- |
| `/api/speech/transcribe` | POST | speech transcription (Whisper) | 3 |
| `/api/conversations/summarise` | POST | conversation summaries (Gemini) | 3 |
| `/api/conversations/catch-up` | POST | catch-me-up summaries | 3 |
| `/api/conversations/ask` | POST | contextual conversation Q&A | 3 |
| `/api/voice-messages/process` | POST | voice message pipeline | 5 |
| `/api/appointments/summarise` | POST | appointment summaries | 5 |
| `/api/queue/match` | POST | queue number matching | 5 |

| `/api/video/token` | POST | video call tokens (LiveKit) | 4 |
| `/api/activity` | GET | activity history (server-side) | later |
| `/api/activity` | POST | record activity | later |
| `/api/activity/<id>` | DELETE | delete activity record | later |
| `/api/settings` | GET | server-side settings | later |
| `/api/settings` | PUT | update server-side settings | later |

## Error codes

| HTTP | Meaning |
| --- | --- |
| 400 | Bad request / validation failure |
| 404 | Unknown endpoint |
| 405 | Method not allowed |
| 413 | Uploaded file too large |
| 500 | Internal error (message is generic in production) |
| 501 | Feature not implemented (always explicit, never fake data) |

## Testing

```bash
cd backend
source .venv/bin/activate
python -m pytest tests/ -v      # 82 tests incl. YAMNet inference, conversation AI + ASL routes
```
