# Historical ASL Provider Research (Phase 2)

> Reference only: the current app uses Gemini for SignBridge. Sign-Speak and
> Sensifai are no longer called by the app.

Scope change (Phase 2): SignBridge is now an **American Sign Language
(ASL) dictation and message composition assistant** — the user signs,
recognised text composes into a message they can copy, share or speak.
Video calling and BIM recognition are removed from the active scope.

This document records verified findings on ASL recognition options for
Phase 4. Facts were checked against live sources; anything behind a
signup wall is reported as unverified.

## Candidates

### 1. Sensifai SignTalk — ✅ RECOMMENDED PRIMARY

Docs: <https://signtalk-translator.sensifai.com/developers>

**Verified:**
- Continuous ASL **sentence** recognition: submit 1–12 evenly-spaced
  JPEG/PNG/WebP frames (base64 data URIs, recommended 640×360, ≤1.5 MB
  per frame, ≤6 MB total) to `POST https://signtalk-translator.sensifai.com/api/v1/run`
  with `"direction": "sign_to_english"` and required `"consent": true`.
- Auth: `Bearer` token or `X-API-Key` header; self-service keys
  (`signtalktranslator_live_…`) created after account signup; optional
  monthly spending cap.
- Pricing: **€0.05 per successful call** from a wallet; failed calls
  (400/402/502/503) are not charged. Rate limit: 60 calls/minute/key.
- Response: `englishTranslation`, `aslGloss`, `timeline`,
  `confidence`, `suggestedResponses` (per-sign confidence/gloss/
  handshape/motion).
- OpenAPI 3.1 spec published at `/api/v1/openapi`.
- Privacy: frames processed in volatile memory only; **never stored,
  logged, or used for training**.

**Not verified:** latency (unpublished); key-issuance flow details
beyond the described signup.

**Integration difficulty:** low-moderate. Flask backend proxies frame
batches (key stays server-side); React captures webcam frames on a
clip loop. Note: batch-of-frames design → polling/clip UX, not true
streaming.

### 2. Sign-Speak — secondary (blocked on account verification)

Site: <https://www.sign-speak.com/> · Docs:
<https://app.theneo.io/sign-speak/sign-speak-api> (+ separate WebRTC
docs) · SDK: <https://github.com/Sign-Speak-Development/sign-speak-react-sdk>
(npm `@sign-speak/react-sdk` v0.7.3)

**Verified:**
- Products: SignCaption (video→caption), avatars, IRIS recognition model
  with continuous signing; marketing shows REST
  `POST https://api.sign-speak.com/v1/sign/translations` with model tiers
  (Glimpse/Glance/View/Gaze) returning translation + confidence + timestamps.
- Docs portal structure: RESTful ASL Recognition (batch), WebSockets Sign
  Language Recognition, a WebRTC suite, Key Management endpoints.
- React SDK is public: `SignRecognition` component, `useSignLanguageRecognition`
  hook, REST + WebSocket streaming modes; auth via API key
  (`setKey(...)` / `SIGN_SPEAK_API_KEY`); PUBLIC keys for client-side,
  PRIVATE keys for server-side.
- Consumer pricing: SignCaption Trial free (15 min credits); Pro
  $19.99/month. **API pricing unpublished** ("custom plan").
- Privacy: uploaded video **is used to train their models** and retained
  "in perpetuity"; no data-deletion mechanism.
- SDK repo and npm package have **no license file**.

**Not verified (behind signup/JS-rendered docs):** request/response
schemas, auth header format, rate limits, quotas, WebRTC flow.

**Integration difficulty:** moderate, but risky on a hackathon timeline:
real specs require an account; quotas unknown; SDK licensing unclear.

**Privacy:** poor for our users — perpetual retention + training on
submitted video without deletion rights.

### 3. Microsoft ASL Citizen — open-source fallback

Project: <https://www.microsoft.com/en-us/research/project/asl-citizen/> ·
Code: <https://github.com/microsoft/ASL-citizen-code> (MIT, **archived
June 2026**)

**Verified:**
- Dataset: ~84k videos, ~2,700 **isolated** signs (dictionary-style, not
  sentences); consented crowdsource under IRB.
- Checkpoints released: I3D weights ~56 MB, ST-GCN weights ~29 MB
  (`checkpoints_v1` release). Code MIT; **weight licence not stated** on
  the release page (commercial inquiries directed to Microsoft).
- Baselines only; no serving pipeline; repo archived/read-only.

**Integration difficulty:** high. Isolated-sign recognition only; video
classification models need a frame pipeline we'd build ourselves.

### 4. Kaggle ASL Signs 1st-place (HuggingFace) — offline fallback

Model: <https://huggingface.co/sign/kaggle-asl-signs-1st-place>

**Verified:**
- `model.tflite` (~11 MB), MIT licence, downloadable without gating.
- Vocabulary: exactly **250 isolated signs**
  (`sign_to_prediction_index_map.json` parsed and confirmed).
- Source: Kaggle competition winner's inference notebook; landmark-based
  input (exact preprocessing contract not verifiable anonymously).

**Integration difficulty:** moderate — TFLite could run in-browser or in
Flask, but 250 isolated signs ≠ continuous translation, and the input
pipeline needs reproduction work.

### 5. Google DeepMind SL2T — dead end (verified)

Blog: <https://deepmind.google/blog/putting-sign-language-ai-into-users-hands/>

SL2T ships only as a built-in Pixel/Gboard feature. **No public API and
no downloadable model** — confirmed. Not usable for third parties.

## Phase 4 update — Sign-Speak SDK verified & integrated

The SDK source (sign-speak-react-sdk v0.7.3, `src/network/rest.ts`)
provided the machine-verifiable schema the docs portal hid behind
JS-rendering: `POST https://api.sign-speak.com/recognize-sign` with
`X-api-key` (not Bearer), base64 `payload`, `single_recognition_mode`,
`request_class: BLOCKING`, model `SLR.2.sm`; 202 → poll
`GET /recognize-sign/{batch_id}`; responses are
`RecognitionResult { prediction: [{ prediction, confidence (log-prob), ... }] }`.
Streamed mode is `wss://api.sign-speak.com/stream-recognize-sign` with
the key in the first message — requires a client-side key, so we
implemented the REST/recorded path through a backend proxy instead.
Integrated in Phase 4; live recognition blocked only on a
`SIGN_SPEAK_API_KEY` credential.

## Recommendation (original)

| Priority | Provider | Why |
| --- | --- | --- |
| **Primary (Phase 4)** | **Sensifai SignTalk** | Fully public, verified, self-service API; sentence-level ASL; clear pricing (€0.05/call); documented auth; OpenAPI spec; strongest privacy (no storage, no training) |
| Secondary | Sign-Speak | Only if an account is registered and quotas/licensing are confirmed; better streaming story (WebSockets/WebRTC + React SDK) but opaque terms and unacceptable default privacy |
| Offline fallback | HuggingFace kaggle-asl-signs TFLite | MIT, 11 MB, 250 isolated signs — an offline "sign dictionary" mode if the API path fails |
| Dictionary fallback | Microsoft ASL Citizen | ~2,700 isolated signs, MIT code, archived repo — larger vocabulary, more integration work |

**Planned Phase 4 approach:** implement `SensifaiProvider` against the
verified v1 API via a Flask backend proxy (`/api/signs/recognise`) so
the key never reaches the client; submit webcam frame batches on a
clip loop; render `englishTranslation` + `aslGloss` timeline with
confidence; require explicit user consent before the first frame is
sent (the API itself requires a `consent: true` flag).

## Isolated vs continuous — the honest line

- **Continuous/conversational ASL translation** (full sentences, live):
  only Sensifai (clip batches) and Sign-Speak claim this. We present
  results as dictation assistance, never interpreter-level accuracy.
- **Isolated sign recognition** (one sign at a time): ASL Citizen and
  the Kaggle model. These power a vocabulary/dictionary mode, not
  conversation.

The SignBridge UI keeps this distinction explicit.

## Required API credentials

- `SENSIFAI_API_KEY` (backend) — primary, self-service after signup.
- `SIGN_SPEAK_API_KEY` (backend/server-side private key) — only if the
  secondary path is pursued.

Missing ASL credentials never block HearHome or any other module —
SignBridge reports recognition as "not connected".

## Unresolved blockers

- Sensifai latency is unpublished — needs a live key to measure before
  committing to the clip-loop UX.
- Sensifai recognises **ASL sentences from ≤12 frames per call** — long
  messages need chunked calls; UX to be designed in Phase 4.
- Sign-Speak licensing (SDK has no licence file) must be resolved before
  any use of its React SDK.

