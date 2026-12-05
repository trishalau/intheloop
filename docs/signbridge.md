# SignBridge

SignBridge includes **My signs**, a browser based feature for teaching the app
signs that matter to you. Add a label such as “Thank you” or “I love you”, then
record five examples of the complete movement at different speeds. The camera stays on the device;
the app compares live hand movement against your saved examples locally.

Saved examples are kept in this browser's local storage. Recognition is a
sample-based prototype and works best when the examples and live signing use the
same hand, camera position, and complete movement. Similar signs may still be
confused.

## Record & Translate

The browser records until the user presses **Stop & Translate**. It samples up
to 16 downscaled JPEG frames locally, then sends those frames in one request to
`POST /api/signs/recognise-frames`. Gemini returns short English glosses. This
mode needs `GEMINI_API_KEY` in `backend/.env` and sends sampled images to the
configured Gemini API.

## Setup

Install frontend dependencies and run `npm run prepare:signbridge-assets` to
download the pinned MediaPipe Hand Landmarker model and copy its local WASM
runtime. MediaPipe tracks the hand for My signs; personal sign examples stay in
the browser and are matched on-device.
