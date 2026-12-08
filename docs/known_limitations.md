# Known Limitations

Honest, verified limitations of the current release.

## Recognition accuracy
- All automated recognition (sound, speech, camera gestures, queue
  announcements) can make mistakes. None of it replaces qualified
  human interpretation in high-stakes situations.
- HearHome's YAMNet thresholds were tuned on synthetic test tones;
  real-world household sounds may need threshold adjustment, and some
  similar sounds (knock vs. speech bursts) can be confused.
- Gemini audio transcription may transcribe faint noise as speech;
  the prompt is hardened but this is a provider-level limitation.
- VoiceBridge returned an empty transcript (honestly) for a pure sine
  tone during verification — correct behaviour, but it means very
  quiet messages may need re-recording.

## SignBridge
- Quick Gestures recognizes only seven built-in gesture categories; it does
  not translate ASL or arbitrary signed conversation.
- A gesture must be visible, high-confidence and stable. Lighting and camera
  framing affect recognition. Review every suggested phrase before using it.
- My Signs recognizes only personal examples the user has recorded on this
  device; its matching quality depends on consistent samples and framing.

## Browser support
- Live speech recognition (Web Speech API): Chrome/Edge fully;
  Safari partial; **Firefox none** — typed communication everywhere.
- One language per recognition session; the Mix mode uses Gemini live
  auto-detection (needs the API key + Chrome).
- Text-to-speech voice availability varies by device and OS; missing
  voices are reported honestly with full-screen text as fallback.

## Background behaviour
- Mobile browsers stop microphone delivery when the screen locks or
  the app switches; the UI reflects the interruption honestly but
  cannot resume automatically. HearHome is best used with the screen
  on (Wake Lock planned).

## AI features
- Require `GEMINI_API_KEY` on the backend. Without it, Catch Me Up,
  Ask, Loop Assistant, VoiceBridge, ClearVisit summaries and
  translation show honest "not configured" states; everything else
  works.
- Gemini models can be slow (10–60 s on hydrogen) or quota-limited;
  a model fallback chain mitigates but does not eliminate this.

## Deployment
- The Vercel deployment serves the Flask API and frontend on one domain.
  Serverless API functions may still have a brief cold start.
- HearHome runs YAMNet in the browser. The first visit downloads about 12 MB
  of model weights; the browser caches them for later visits. First-use time
  depends on the visitor's connection and device.

## Privacy
- Speech recognition in Chrome/Edge processes audio via Google's
  speech service (browser-level behaviour). Sound classification and
  AI features send audio/text to Google Gemini via our backend.
  SignBridge recognition is fully on-device. Nothing is stored
  server-side; local storage holds only preferences, phrases and
  activity titles.
