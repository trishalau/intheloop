# Deployment Guide

Target architecture: **Vercel** (frontend SPA + PWA) + **Render** (Flask
backend with YAMNet + the ASL letter model as repo assets).

## Backend (Render)

`backend/render.yaml` defines the service:

- Runtime: Python 3.13, build `pip install -r requirements.txt`
- Start: `gunicorn app:app --workers 1 --threads 4 --timeout 300 --bind 0.0.0.0:$PORT`
  (single worker: YAMNet loads once per process, ~17 MB; the 300 s
  timeout covers the first-request model load)
- Health check: `/api/health`

**Manual steps** (render.yaml cannot carry secrets):

1. Create a new Web Service on Render from the GitHub repo, root
   directory `backend` (or import render.yaml).
2. Set environment variables in the Render dashboard:
   - `GEMINI_API_KEY` (required for AI features: summaries, assistant,
     VoiceBridge transcription, SignBridge frame recognition)
   - `FRONTEND_URL` = the deployed Vercel URL (CORS allow-list)
   - `SECRET_KEY` (generate in the dashboard)
   - Optional: `GEMINI_MODEL`, `SIGN_SPEAK_API_KEY`, `ASL_PROVIDER`
3. Deploy and verify `https://<backend>.onrender.com/api/health`.

## Frontend (Vercel)

1. Import the GitHub repo on Vercel; root directory `frontend`
   (framework preset: Vite — detected automatically).
2. Set the environment variable:
   - `VITE_API_BASE_URL` = `https://<backend>.onrender.com`
3. `vercel.json` handles SPA route rewrites (deep links like
   `/talk-together` serve `index.html`) and asset caching.

## PWA

`manifest.webmanifest` + icons + `sw.js` (static-assets-only caching;
API responses are never cached) are included and registered on HTTPS.
The app is installable on mobile home screens.

## Local production check

```bash
cd backend && gunicorn app:app --workers 1 --bind 0.0.0.0:8000
cd frontend && npm run build && npx vite preview
```

## Post-deployment verification

1. Frontend URL loads; navigation to every module works (deep link).
2. `/api/health` returns ok from the backend URL.
3. Dashboard device-readiness shows the backend as connected.
4. With `GEMINI_API_KEY` set: TalkTogether Catch Me Up, Loop Assistant,
   VoiceBridge transcription, ClearVisit summaries work.
5. HearHome classification works (model loads on first request — allow
   up to ~30 s on cold start).
6. Microphone/camera prompts appear over HTTPS.

## Notes

- HTTPS is required for mic/camera — both hosts provide it by default.
- Render free tier: the service sleeps after inactivity; first request
  after wake takes ~30–60 s (model + TF import). For the demo, keep the
  service warm or use a paid instance.
- Never commit `.env` files; secrets live only in host dashboards.
