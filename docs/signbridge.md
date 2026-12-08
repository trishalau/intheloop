# SignBridge

**Your hands. Your message. Your way.**

SignBridge is a visual communication assistant built for quick, face-to-face communication. Its default **Quick Gestures** mode uses MediaPipe's pretrained Gesture Recognizer to recognize seven built-in hand gestures from a live camera: `Thumb_Up`, `Thumb_Down`, `Open_Palm`, `Closed_Fist`, `Pointing_Up`, `Victory`, and `ILoveYou`.

Each gesture maps to an editable phrase, such as “Yes, okay.” or “I need assistance.” The gesture must pass a confidence threshold and remain stable briefly. SignBridge then adds its phrase directly to the editable message. Stability and cooldown checks prevent the phrase from repeating while the gesture is held. The person can edit the message, then choose when to speak, copy, share, or show it full-screen. The gesture-to-phrase map is saved in the current browser.

These are **configurable gesture shortcuts**, not ASL translations. They do not understand ASL grammar or translate arbitrary signed conversation. Quick Gestures run locally in the browser; camera frames are not sent to Gemini.

## My Signs (optional)

My Signs preserves personal gesture recognition. A person records examples, assigns a communication phrase, and can use that saved gesture later. Recognized personal signs are also added directly to the message. One-handed signs are recorded with both left and right hands; two-handed signs use both hands together. Samples and labels stay in the browser's local storage. Saved phrases can be edited or deleted.

## Technology

- **Gesture shortcuts:** Google's MediaPipe Tasks Vision `GestureRecognizer` and its official pretrained gesture model, loaded once per SignBridge session.
- **Camera:** the shared InTheLoop camera service. The camera starts only after the person chooses to turn it on and is released when they leave SignBridge.
- **My Signs:** MediaPipe hand landmarks plus locally stored example sequences and the existing local matcher.
- **Message output:** the browser's speech synthesis, clipboard, share sheet, and full-screen display.

Model and MediaPipe WASM assets are served by the app. The first visit needs an internet connection to load the site assets; after they are cached by the browser, recognition does not require a Gemini key or a recognition API.

## Limitations

Quick Gestures recognizes only the seven listed categories. A gesture must be visible and stable, and confidence scores can be wrong. Phrases are added automatically, so review the message before using it. Gesture shortcuts are not a replacement for a qualified interpreter or a full sign-language translation system.

The previous 250-class isolated-ASL model files and code are retained in the repository for possible future development, but are not loaded or shown in the SignBridge workflow.

## Attribution

- [MediaPipe Gesture Recognizer for Web](https://ai.google.dev/edge/mediapipe/solutions/vision/gesture_recognizer/web_js), provided by Google AI Edge and the MediaPipe project.
- [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision), used for browser-side hand tracking and inference.
