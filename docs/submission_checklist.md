# Hackathon Submission Checklist

Deadline: **8 December 2026, 12 PM MYT.**

## Status legend: ✅ done · ⬜ pending (manual) · 🔶 partially done

| # | Item | Status | Notes |
| --- | --- | --- | --- |
| 1 | GitHub repository URL | ✅ | https://github.com/trishalau/intheloop — public |
| 2 | Genuine commits 1–7 Dec 2026 | ✅ | 36 commits, all authentic development history (no backdating) |
| 3 | Working product (40% of judging) | ✅ | All 7 modules + assistant implemented; 91 backend + 80 frontend tests; live AI endpoints verified |
| 4 | Live product URL | ⬜ | Manual: deploy the Vercel Services project and verify docs/deployment.md |
| 5 | Two-minute demo video | ⬜ | Script below — record after deployment |
| 6 | One-line target user statement | ✅ | "Built for my deaf mother, who communicates using American Sign Language, to help her access everyday sounds, conversations and communication more independently." — **confirm her comfort with this wording** |
| 7 | Proof of real-user usage | ⬜ | Screenshot/photo/video of the user completing a task from docs/user_testing.md, with consent |

## Demo video script (2:00)

- **0:00–0:15 — Hook.** "This is intheloop. My deaf mother uses American
  Sign Language — and every day, doorbells, family conversations and
  voice notes are locked behind sound. We're changing that."
- **0:15–0:40 — HearHome.** Live: play a doorbell/phone tone, show the
  visual alert and detection history. Real model output.
- **0:40–1:05 — TalkTogether.** Have someone speak a short conversation
  with a plan and a question; show live captions, then press Catch Me Up
  and show the grounded summary (proposal correctly NOT a decision).
- **1:05–1:25 — SignBridge.** Turn on the camera and hold a supported
  gesture (for example, thumbs up). Review its configured phrase, add it to
  the message, then show the edit/copy/speak controls. Explain that these
  are gesture shortcuts, not sign-language translation.
- **1:25–1:45 — Support features.** Quick cuts: SpeakForMe full-screen
  card; VoiceBridge upload → transcript; QueueSense number match alert;
  Loop Assistant answering "What sounds were detected today?"
- **1:45–2:00 — Real-world value.** Genuine user moment (if consented
  footage exists) or the one-line statement. Close on the tagline:
  **"intheloop. — Everyone deserves to be in the loop."**

**Rules for the recording:** only demo verified features; never
claim gesture shortcuts translate ASL or fabricate activity; controlled
conversations are fine if labelled.

## Manual actions remaining (owner: trisha)

1. Deploy the Vercel Services project with `GEMINI_API_KEY` configured for
   Preview and Production. Then verify `/api/health` and HearHome using
   docs/deployment.md.
2. Confirm the target-user statement wording with the family member.
3. Run the user-testing session (docs/user_testing.md — 8 tasks).
4. Record the demo video against the live deployed URL.
5. Collect and consent-check usage evidence.
6. Submit before the deadline.

## Judging-criteria coverage

- **Working product (40%):** every module runs locally now; deploy to
  make it publicly verifiable.
- **Real-world usefulness (30%):** driven by a real deaf ASL user's
  daily barriers; user testing validates it.
- **Creativity (20%):** Catch Me Up grounded summaries, deterministic
  multilingual queue matching, on-device configurable gesture shortcuts with
  personal sign training, honest-unavailable AI states.
- **Demo (10%):** script above; practice the HearHome and Catch Me Up
  beats — they are the strongest live moments.
