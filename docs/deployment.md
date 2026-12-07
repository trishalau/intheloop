# Deployment Guide

The Vercel project serves both apps from one domain: the React/Vite frontend
and the Flask API. The root `vercel.json` routes `/api/*` to Flask and all
other paths to the frontend. Production frontend requests use relative `/api`
URLs, so there is no Render URL or cross-domain CORS request.

## Vercel project setup

1. Set the Vercel project root directory to the repository root (`.`).
2. Set the project framework to **Services**.
3. Keep the root `vercel.json`. It declares `frontend/` as the web service and
   `backend/` as the Flask service (`run:app`).
4. Add `GEMINI_API_KEY` as an encrypted Vercel environment variable for Preview
   and Production. Do not add it as a `VITE_` variable.
5. Deploy from the repository. `/api/health` should return the Flask health
   response on the same domain as the frontend.

The API service uses the small `backend/requirements.txt` runtime list. HearHome
uses browser-side TensorFlow.js YAMNet, so the Vercel Flask bundle does not
install TensorFlow. Optional local dependencies for the diagnostic
`POST /api/audio/classify` endpoint are listed in
`backend/requirements-sound.txt`.

## Local setup

For local development, run Flask from `backend/` and Vite from `frontend/` as
described in the root README. The frontend defaults to `http://localhost:8000`
for API calls. In production it uses the same Vercel domain automatically.

The browser downloads HearHome's static YAMNet model on first use and caches it
locally. Flask handles Gemini-backed features. Vercel serverless functions can
still have occasional cold starts, but there is no separate Render service
that sleeps. Never commit `.env` files; keep secrets in Vercel environment
settings.
