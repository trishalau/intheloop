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
    "geminiModel": "gemini-2.0-flash",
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

## Prepared stubs (return 501 until their phase)

| Endpoint | Method | Feature | Phase |
| --- | --- | --- | --- |
| `/api/audio/classify` | POST | environmental sound classification (YAMNet) | 2 |
| `/api/speech/transcribe` | POST | speech transcription (Whisper) | 3 |
| `/api/conversations/summarise` | POST | conversation summaries (Gemini) | 3 |
| `/api/conversations/catch-up` | POST | catch-me-up summaries | 3 |
| `/api/conversations/ask` | POST | contextual conversation Q&A | 3 |
| `/api/voice-messages/process` | POST | voice message pipeline | 5 |
| `/api/appointments/summarise` | POST | appointment summaries | 5 |
| `/api/queue/match` | POST | queue number matching | 5 |
| `/api/signs/recognise` | POST | BIM sign recognition | 4 |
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
python -m pytest tests/ -v
```
