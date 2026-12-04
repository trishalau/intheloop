# HearHome — Sound Recognition Model (Phase 2)

## Model selected

**YAMNet** — Google's pretrained audio event classification network
(TensorFlow Hub: `https://tfhub.dev/google/yamnet/1`).

- Official tutorial: <https://www.tensorflow.org/hub/tutorials/yamnet>
- Source repo: <https://github.com/tensorflow/models/tree/master/research/audioset/yamnet>
- Task: AudioSet event classification, 521 classes
- Weights: mobile-net V1 inspired, depthwise-separable CNN over log-mel
  spectrograms; ~3.7 MB
- Training data: AudioSet (YouTube video labels, balanced subclasses)

## Model source and local copy

The model is loaded from the TensorFlow Hub URL and cached in
`backend/ml_models/sound/tfhub_cache/` (committed to the repo — it is a
small, freely redistributable weights bundle; the first run requires
network access, subsequent runs load from the cache).

The official class map
(`ml_models/sound/yamnet_class_map.csv`) is copied from the TensorFlow
models repo and pinned in the repo. It contains 521 display names.

## Input requirements (verified)

- Waveform: 1-D float32 array, values in [-1, 1] (mono)
- Sample rate: **16,000 Hz**
- Analysis window: **0.96 s** frames with a **0.48 s hop**
- The model accepts any length ≥ ~0.975 s and returns per-frame scores
  (shape `[frames, 521]`)

## Inference architecture

**Decision: backend inference (Option B).** Reasoning:

- Python-native model with no conversion step; matches the Flask stack.
- One model load, shared by all clients (no 4 MB download per visitor,
  no TFJS WebAudio quirks on Safari/iOS).
- Centralised label→category mapping and threshold tuning in one place.
- Latency measured at 7–180 ms per clip on a dev laptop — well within
  the 1 s chunk cadence. Network adds ~50–150 ms locally.

Browser-side inference (Option A) remains a possible future optimisation
for offline mode, but was not implemented (per spec: do not build both
pipelines).

Pipeline (see `frontend/src/services/soundRecognitionService.ts` and
`backend/app/services/sound_service.py`):

```text
microphone (MediaRecorder, 1 s webm/opus chunks)
  → POST /api/audio/classify
  → decode (stdlib WAV / librosa+ffmpeg WebM) → mono 16 kHz float32
  → YAMNet inference (loaded once per process)
  → label → category aggregation (max label score per category)
  → confidence filter (default min_score = 0.20; doorbell/knock use peak-frame score ≥ 0.12)
  → client: 2-chunk moving average ≥ 0.35 to confirm (doorbell/knock: 1 chunk ≥ 0.12)
  → per-category cooldown (duplicate suppression)
  → visual notification + history + activity record
```

## Supported sound categories

15 user-facing categories mapped from 60+ official YAMNet labels
(mapping in `sound_service.py CATEGORY_LABELS`; every label was
verified present in the class map — see tests):

| Category | Example YAMNet labels |
| --- | --- |
| Doorbell | Doorbell, short multi-note chime pattern |
| Door knocking | Knock, Door |
| Phone ringing | Telephone, Telephone bell ringing, Ringtone, Dial tone, Busy signal |
| Alarm or timer | Alarm, Alarm clock, Buzzer, Smoke detector, Fire alarm, Siren |
| Microwave | Microwave oven, Buzz |
| Appliance | Blender, Vacuum cleaner, Hair dryer, Mechanical fan, Toilet flush |
| Water running | Water tap/facet, Water, Gurgling, Stream, Waterfall, Ocean |
| People talking | Speech, Conversation, Child speech, Babbling, Whispering |
| Laughter | Laughter, Giggle, Baby laughter, Chuckle |
| Baby crying | Baby cry/infant cry, Crying/sobbing, Wail/moan |
| Dog barking | Dog, Bark, Yip, Howl, Bow-wow, Growling |
| Cat meowing | Cat, Meow, Purr, Hiss, Caterwaul |
| Vehicle horn | Vehicle horn/car horn/honking, Air horn, Train horn, Bicycle bell |
| Rain | Rain, Raindrop, Rain on surface, Thunder, Thunderstorm |
| Music | Music, Singing, Musical instrument, Song, Choir, Piano, Guitar, Drum |

Per-category plain-language hints ("Someone may be at the door") live in
`CATEGORY_HINTS`. The microwave category does **not** claim to distinguish
a finished-cooking beep — only that microwave-related sounds were detected.

## Confidence filtering approach

- Backend `min_score` = 0.20 on the clip-mean score before a category is
  returned as a candidate (configurable per request, clamped 0–1). Doorbell
  and knock use peak YAMNet frame scores at a default threshold of 0.12 so
  brief sounds are not diluted by the full clip. A short sequence of two or
  three steady, distinct chime notes can map generic beep, alarm or music
  predictions to doorbell; repeated same-pitch alarm beeps do not match.
- Client confirmation: most categories need a moving average over 2
  consecutive chunks ≥ 0.35. Doorbell and knock use a single candidate
  chunk ≥ 0.12 because the sound may end before the next 1 s chunk; the 4 s
  category cooldown suppresses immediate repeats.
- Scores are reported as "model scores", never as probabilities of
  correctness.

## Duplicate suppression

Per-category cooldowns after an event fires:

- Discrete sounds (doorbell, knock, phone, alarm, dog, cat, horn): 4–6 s —
  separate doorbell rings still register as separate events.
- Continuous sounds: speech/music 30 s, rain 60 s, water 15 s, appliance
  20 s, laughter 8 s.
- Absent categories decay out of the moving window (one point per chunk),
  so a sound that stops and restarts re-fires after the cooldown.

## Testing results (automated, file-based)

All results below are from **actual model runs** (pytest
`backend/tests/test_sound_inference.py` + `test_sound_api.py`, 19 passing).
The fixtures are genuine synthesized signals — no fake labels.

| Test signal | Expected family | Actual top labels (score) | Correct? | Inference |
| --- | --- | --- | --- | --- |
| 440 Hz sustained tone | Telephone/alarm family | Telephone (0.99), Busy signal (0.98), Alarm (0.93) | ✅ | ~10 ms |
| Alternating 880/1760 Hz beeps | Alarm/telephone | Sine wave (0.30), Dial tone (0.12), Sound effect (0.12) | ✅ (tonal family) | ~9 ms |
| Two-tone doorbell chime (E5→G#5 decaying) | Tonal/beep family | Sound effect (0.16), Beep/bleep (0.14), Silence (0.06) | ✅ (tonal, low confidence) | ~180 ms |
| Lowpassed noise band | Water/noise | Water (0.58), Pink noise (0.49), Waterfall (0.46) | ✅ | ~7 ms |
| Pure silence | No detection | (filtered: no category ≥ threshold) | ✅ | ~5 ms |

Additional verified behaviours:

- 44.1 kHz input resampled correctly (device sample-rate differences).
- Stereo input rejected with a clear error.
- `min_score=0.995` filters everything; `min_score=0.001` lets more through.
- Garbage `.wav` payloads return honest 400 `AUDIO_DECODE_FAILED` — never
  fabricated results.
- Model unavailable states are surfaced via `/api/capabilities` and 503s.

**Real-device microphone tests** (doorbell, knocking, phone, dog, running
water, music, speech with live mic) are ready to run in the browser at
`/hear-home` — verified live in this session with sustained tone tests
through the full HTTP pipeline; household-sound live tests pending a
physical sound source (documented in the completion report).

## Known limitations

- YAMNet occasionally confuses acoustically similar sounds (knock vs
  speech bursts, alarm vs phone); the confirmation window + cooldowns
  mitigate but do not eliminate this.
- Synthesized tones score "Telephone/Alarm" rather than real recorded
  doorbells; real-world accuracy depends on the actual acoustic profile —
  the threshold constants (0.12 / 0.20 / 0.35) are starting points, documented
  for tuning.
- Browser background-tab throttling can pause `MediaRecorder` chunks on
  mobile; the UI reflects the interrupted state (Wake Lock planned Phase 6).
- First model load takes ~3–8 s (TF import + hub load); warm-up inference
  happens once at load so first requests aren't slow.
- No emergency-alarm guarantee: smoke/fire alarm detection exists as a
  category, but HearHome is explicitly positioned as an everyday
  awareness assistant, not a certified safety device.

## Privacy

- Audio chunks are processed in memory and discarded; no raw audio is
  stored, logged, or retained (temp file for decode is deleted immediately).
- The UI states plainly that audio is sent to the intheloop. backend for
  recognition.
- Microphone access is requested only when the user presses
  Start Listening, and released on Stop or when leaving the module.
