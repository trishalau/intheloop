# InTheLoop

**Everyone deserves to be in the loop.**

InTheLoop is an accessibility companion for Deaf and hard-of-hearing people. It brings everyday sound alerts, conversation support and communication tools together in one place, with English, Bahasa Melayu and Chinese interface options.

> Built for the ILMUcode: Jom Bina 2026 hackathon.

## Development process and credits

I used **ILMUcode** to build the project's foundation and the majority of its initial implementation. I also used [OpenAI Codex](https://openai.com/codex/) to debug issues and refine parts of the app. The third-party libraries, models and services used by InTheLoop are credited in the technology list below; the full package lists are in [`frontend/package.json`](frontend/package.json) and [`backend/requirements.txt`](backend/requirements.txt).

## Try InTheLoop

Open the live app at **[intheloop-tl.vercel.app](https://intheloop-tl.vercel.app)**. Visitors do not need to install anything or enter an API key. The React app and Flask API are hosted together on Vercel; Gemini features use the project's server-side key. All visitors share that key's usage quota, so AI features may be limited if the provider's quota or rate limit is reached.

HearHome's sound model runs in the browser. The first time someone uses it, their browser downloads about 15 MB of model files and caches them for later visits. Microphone and camera features ask for permission when the visitor starts them.

## Problem statement and inspiration

Deaf and hard-of-hearing people can miss everyday information that is often delivered only through sound: a knock at the door, a family conversation, a voice message or a queue number called in a busy room. In Malaysia, conversations may also switch between English, Malay, Mandarin and Cantonese, making communication tools that handle only one language less useful.

My mom is deaf, so her daily struggles have deeply inspired me. I wanted to build something that could make these moments easier to notice and join, while keeping the person in control. InTheLoop is only a small hackathon prototype, but it comes from a big hope: that my mom and others like her can feel more included, connected and in the loop.

## Demo features and technology

| Feature | What it does | Technology used |
| --- | --- | --- |
| **HearHome** | Turns selected household sounds—such as door knocks, doorbells, ringing alerts, alarms and nearby speech—into visual alerts and a sound history. | React microphone controls and `MediaRecorder`; **TensorFlow.js YAMNet** runs on the visitor's device. |
| **TalkTogether** | Shows live captions, supports English, Malay, Mandarin and Cantonese, and offers translation, conversation summaries and transcript questions. | Browser **Web Speech API** for selected recognition languages; **Gemini Live** for Mix transcription; Flask API and Gemini for AI summaries, Q&A and translation. |
| **SignBridge — visual communication** | Use seven pretrained camera gesture shortcuts with configurable phrases, or create personal gestures in My Signs. Recognized phrases are added directly to the message, which you can edit, copy, share, display or speak. | **Google MediaPipe Gesture Recognizer** and MediaPipe Tasks Vision run locally in the browser; personal sign matching stays on-device. |
| **SpeakForMe** | Turns typed messages and quick phrases into speech, and supports a typed-and-spoken two-way conversation. | Browser **Speech Synthesis API** for text-to-speech; browser speech recognition for spoken replies; local storage for personal phrases. |
| **VoiceBridge** | Transcribes uploaded voice messages, summarizes useful details and suggests replies. | Flask audio-upload API; **Gemini** for transcription, analysis, translation and reply suggestions; browser speech synthesis for listening to text. |
| **ClearVisit** | Helps prepare for an appointment, follow it with captions, keep notes and make a summary. Appointment details can be saved locally or added to a calendar. | React appointment workflow; browser speech recognition; Flask/Gemini for requested summaries; browser local storage and downloadable calendar files. |
| **QueueSense** | Listens for spoken queue announcements and highlights a possible match to the number the user entered. | Browser **Web Speech API** plus local, deterministic parsing and queue-number matching; visual alerts and vibration where supported. |
| **Loop Assistant** | Answers questions using recent activity recorded in the app. | Flask API and Gemini; activity context is stored locally in the browser and sent when the user asks. |

## Accessibility and privacy

- Adjustable text size, high contrast, reduced motion and responsive layouts.
- English, Bahasa Melayu and Chinese interface translations.
- Microphone and camera features start only when the user chooses to start them.
- SignBridge's Quick Gestures and personal My Signs recognition run locally in the browser. Camera frames are not sent to Gemini.
- HearHome classifies microphone audio on the visitor's device with TensorFlow.js. Audio chunks are not uploaded or stored. The first visit downloads the model files; the browser keeps a local cached copy for later visits.
- Gemini requests for summaries, Q&A, uploaded audio and sampled video frames go through the Flask backend. TalkTogether Mix streams microphone audio from the browser to Gemini using a short-lived token created by the backend.
- Browser speech recognition support varies. In Chrome or Edge, speech may be processed by the browser's speech service; check the browser's privacy settings.

This is a hackathon prototype. Sound and speech recognition can make mistakes. HearHome is not an emergency alarm, SignBridge is not a qualified sign-language interpreter, and important medical or queue information should be confirmed with the relevant person or display.

## Run the demo locally

Requirements: Node.js 20.19+ or 22.12+, and Python 3.13 recommended.

### 1. Install the frontend

```bash
cd frontend
npm install
cp .env.example .env  # Windows PowerShell: Copy-Item .env.example .env
```

### 2. Install the backend

In a second terminal:

```bash
cd backend
python3 -m venv .venv          # Windows PowerShell: py -3.13 -m venv .venv
source .venv/bin/activate       # Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env            # Windows PowerShell: Copy-Item .env.example .env
```

For local development, Gemini-powered features need a key. In `backend/.env`, set:

```dotenv
GEMINI_API_KEY=your_key_here
```

### 3. Start both servers

In the frontend terminal:

```bash
npm run dev
```

In the backend terminal, with the virtual environment active:

```bash
python run.py
```

Open **http://localhost:5173**. The frontend uses `http://localhost:8000` for the backend by default.

The hosted app already has its Gemini key configured on the backend. Do not put a private API key in the frontend or share it in the repository. Visitors to the hosted app do not need their own key; their AI requests use the project's shared quota.

## Models and first-run downloads

HearHome's TensorFlow.js YAMNet model files and class map are included under `frontend/public/models/yamnet/` and served as static files. On first use, the browser loads the model and caches it locally; later visits can use the cached copy. An internet connection is needed for the initial app/model download. The model is provided under Apache 2.0; see its included license.

SignBridge's MediaPipe Gesture Recognizer model, MediaPipe Tasks Vision WASM files and hand-landmark model are included under `frontend/public/signbridge/`. `npm install` installs the runtime package and `npm run build` builds the app. If you refresh the MediaPipe assets, run `npm run prepare:signbridge-assets` from `frontend` to copy the matching non-module WASM loader and download the hand model. No Gemini key or separate ASL model download is needed for SignBridge. Recognized gestures add their configured phrases directly to the message; stability checks prevent repeats while the same pose is held. The previous 250-class ASL model is retained in the repository for future development and is not loaded by the app.

HearHome does not depend on the backend diagnostic sound-classification route. Its YAMNet model runs in the browser, avoiding a large TensorFlow install in the hosted Flask API.

## Tech stack

- **Frontend:** [React](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [React Router](https://reactrouter.com/), [Lucide](https://lucide.dev/) icons and [OpenCC-JS](https://github.com/nk2028/opencc-js) for Simplified Chinese captions.
- **Backend and hosting:** [Python](https://www.python.org/), [Flask](https://flask.palletsprojects.com/), Flask-CORS, Requests and [Vercel](https://vercel.com/docs).
- **On-device/browser features:** [TensorFlow.js](https://www.tensorflow.org/js), [Google LiteRT.js](https://github.com/google-ai-edge/LiteRT/tree/main/litert/js), [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision), and browser APIs for speech recognition and synthesis, audio, recording and local storage.
- **AI and sound models:** [Google Gemini API](https://ai.google.dev/gemini-api/docs) for selected language and media tasks; [YAMNet](https://tfhub.dev/google/yamnet/1) for environmental sound classification; the [Kaggle ASL Signs 1st-place model](https://huggingface.co/sign/kaggle-asl-signs-1st-place), retained in the repository but not used by the current SignBridge workflow.

## Project structure

```text
frontend/                   React and TypeScript app
backend/                    Flask API and AI/model services
  app/routes/               HTTP endpoints
  app/services/             Gemini, sound and voice services
  ml_models/sound/          Optional backend sound-classifier cache
docs/                       Architecture, API and feature notes
```

See [`docs/architecture.md`](docs/architecture.md) for more detail. Personal settings and samples use browser storage.
