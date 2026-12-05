# SignBridge

SignBridge has two experimental live tools: fingerspell ASL letters A–Z, or
recognize a personal set of signs recorded by the user. **Record & Translate**
remains a separate Gemini-powered video feature.

## Live modes

- **Spell A–Z:** the app tracks one hand with MediaPipe. It sends the 21 hand
  landmarks to the local Flask endpoint `POST /api/signs/recognise-letter`.
  The public Random Forest classifier returns letter predictions; a hold-and-release
  filter builds a sequence in the message composer. It follows the ASL alphabet
  chart for static handshapes. J and Z are classified
  from their held end handshapes, rather than the full movement.
- **Spell A–Z + my signs:** both local letter recognition and saved personal
  signs run together.
- **My signs:** the user names a sign and records three 2.8-second examples.
  The browser keeps these sequences in local storage and compares future hand
  landmark sequences on-device. The matching is personal to this browser; it
  is a sample-based prototype rather than a general trained model. It works
  best when examples use the same hand, camera position and complete movement.

The examples can be signs such as “Thank you” or “I love you”. Users can
remove a saved sign at any time. Videos are never saved or uploaded by these
live modes. A–Z mode sends landmark coordinates to the app backend, not video.

## Record & Translate

The browser records until the user presses **Stop & Translate**. It samples up
to 16 downscaled JPEG frames locally, then sends those frames in one request to
`POST /api/signs/recognise-frames`. Gemini returns short English glosses. This
mode needs `GEMINI_API_KEY` in `backend/.env` and sends sampled images to the
configured Gemini API.

## Setup and model sources

Install frontend dependencies and run `npm run prepare:signbridge-assets` to
download the pinned 7.8 MB MediaPipe Hand Landmarker model and copy its local
WASM runtime. The A–Z backend needs the `scikit-learn` and `joblib` dependencies in
`backend/requirements.txt` and the public model files in
`backend/ml_models/asl_letters/`. The classifier and labels are from
[harshittt15/sign-language-translator](https://github.com/harshittt15/sign-language-translator); its
upstream repository declares MIT; attribution is included beside the model.

## Limits

This is an ASL fingerspelling and personal-sign prototype, not continuous ASL
translation. Custom sign matching compares a few recordings from the same
user and may confuse signs with similar hand shapes or movement. J and Z are
recognized as held poses. Good lighting, a visible hand, and consistent
recordings improve results.
