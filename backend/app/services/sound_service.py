"""
Environmental sound classification service (HearHome, Phase 2).

Runs Google's pretrained YAMNet model (TensorFlow Hub) on the backend.
The model is loaded once and reused across requests. Audio is decoded,
converted to mono and resampled to 16 kHz float32 — the model's required
input format — before inference.
"""

import csv
import logging
import os
import threading
import time

logger = logging.getLogger(__name__)

MODEL_DIR = os.path.join(os.path.dirname(__file__), "..", "..", "ml_models", "sound")
CLASS_MAP_PATH = os.path.join(MODEL_DIR, "yamnet_class_map.csv")
TFHUB_CACHE = os.path.join(MODEL_DIR, "tfhub_cache")

# YAMNet expects mono 16 kHz float32 waveforms.
TARGET_SAMPLE_RATE = 16_000
# Cap incoming audio length to keep inference bounded while retaining a full
# timer/ringtone sample, which may include several seconds before its alert.
MAX_AUDIO_SECONDS = 15.0

# Default inference score threshold: below this, we report "uncertain"
# rather than a category. Knock has a separate transient-aware threshold below.
DEFAULT_MIN_SCORE = 0.20
# Short door sounds may occupy only part of one YAMNet frame, so use peak
# frame scores and lower category-specific thresholds.
CATEGORY_MIN_SCORES = {"knock": 0.12, "doorbell": 0.12, "phone": 0.10, "timer": 0.05}
TIMER_CLOCK_MIN_SCORE = 0.015
TIMER_ALARM_MIN_SCORE = 0.05
TIMER_RINGTONE_MAX_SCORE = 0.10


def _looks_like_chime(waveform, sample_rate: int) -> bool:
    """Recognize a short sequence of distinct, steady chime notes.

    YAMNet often calls doorbell chimes generic beeps, alarms or music. This
    lightweight signal check looks for two or three adjacent tonal notes;
    repeated same-pitch beeps are left to the alarm classifier.
    """
    import numpy as np

    frame_size = max(128, int(sample_rate * 0.04))
    hop_size = max(64, int(sample_rate * 0.02))
    if len(waveform) < frame_size * 6:
        return False

    starts = np.arange(0, len(waveform) - frame_size + 1, hop_size)
    frames = np.stack([waveform[start : start + frame_size] for start in starts])
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    max_rms = float(np.max(rms))
    if max_rms < 0.005:
        return False

    window = np.hanning(frame_size).astype(np.float32)
    spectrum = np.abs(np.fft.rfft(frames * window, axis=1))
    frequencies = np.fft.rfftfreq(frame_size, 1.0 / sample_rate)
    band = (frequencies >= 350) & (frequencies <= 3000)
    band_spectrum = spectrum[:, band]
    band_frequencies = frequencies[band]
    peak_indices = np.argmax(band_spectrum, axis=1)
    peak_power = band_spectrum[np.arange(len(starts)), peak_indices]
    total_power = np.sum(band_spectrum, axis=1) + 1e-8
    dominant_hz = band_frequencies[peak_indices]
    tonal_ratio = peak_power / total_power

    active = (rms >= max(0.003, max_rms * 0.12)) & (tonal_ratio >= 0.24)
    note_runs: list[list[float]] = []
    current: list[float] = []
    last_index: int | None = None
    for index, frequency in enumerate(dominant_hz):
        if not active[index]:
            if current:
                note_runs.append(current)
                current = []
            last_index = None
            continue

        if current and last_index == index - 1:
            median = float(np.median(current))
            if abs(float(frequency) / median - 1.0) <= 0.12:
                current.append(float(frequency))
            else:
                note_runs.append(current)
                current = [float(frequency)]
        else:
            if current:
                note_runs.append(current)
            current = [float(frequency)]
        last_index = index

    if current:
        note_runs.append(current)
    notes = [float(np.median(run)) for run in note_runs if len(run) >= 5]
    if not 2 <= len(notes) <= 3:
        return False

    # At least two distinct pitches must be present; same-note alarm pulses
    # do not qualify as a doorbell chime.
    return any(abs(notes[i] / notes[i - 1] - 1.0) >= 0.12 for i in range(1, len(notes)))

# ---------------------------------------------------------------------------
# Category mapping: user-friendly categories built from official YAMNet
# display_name labels (all verified present in yamnet_class_map.csv).
# ---------------------------------------------------------------------------

CATEGORY_LABELS: dict[str, list[str]] = {
    # Door and visitors
    "doorbell": ["Doorbell"],
    "knock": ["Knock", "Door"],
    # Phones and devices
    # Keep phone events specific to ringtone evidence. Generic telephone
    # sounds also occur in timer and electronic alert recordings.
    "phone": ["Ringtone"],
    # YAMNet has a distinct Alarm clock class; keep it separate from phones
    # and general alarms so clock/timer alerts can be logged clearly.
    "timer": ["Alarm clock"],
    "alarm": [
        "Alarm",
        "Buzzer",
        "Smoke detector, smoke alarm",
        "Fire alarm",
        "Car alarm",
        "Siren",
        "Civil defense siren",
    ],
    # Household sounds
    "microwave": ["Microwave oven", "Buzz"],
    "appliance": [
        "Blender",
        "Vacuum cleaner",
        "Hair dryer",
        "Electric shaver, electric razor",
        "Mechanical fan",
        "Sink (filling or washing)",
        "Bathtub (filling or washing)",
        "Toilet flush",
    ],
    "water": ["Water tap, faucet", "Water", "Gurgling", "Stream", "Waterfall", "Ocean", "Trickle, dribble"],
    # People
    "speech": [
        "Speech",
        "Conversation",
        "Child speech, kid speaking",
        "Narration, monologue",
        "Babbling",
        "Whispering",
        "Hubbub, speech noise, speech babble",
    ],
    "laughter": ["Laughter", "Giggle", "Baby laughter", "Chuckle, chortle"],
    "baby_crying": ["Baby cry, infant cry", "Crying, sobbing", "Wail, moan"],
    # Animals
    "dog": ["Dog", "Bark", "Yip", "Howl", "Bow-wow", "Growling", "Whimper (dog)"],
    "cat": ["Cat", "Meow", "Purr", "Hiss", "Caterwaul"],
    # Outdoor sounds
    "vehicle_horn": ["Vehicle horn, car horn, honking", "Air horn, truck horn", "Train horn", "Bicycle bell"],
    "rain": ["Rain", "Raindrop", "Rain on surface", "Thunder", "Thunderstorm"],
}

# Plain-language descriptions per category (surfaced in the UI).
CATEGORY_HINTS: dict[str, str] = {
    "doorbell": "Someone may be at the door.",
    "knock": "Someone may be knocking at the door.",
    "ringing": "A phone or timer may be ringing.",
    "alarm": "An alarm or buzzer may be going off.",
    "microwave": "A microwave may be running or finished.",
    "appliance": "A household appliance may be running.",
    "water": "Water may be running somewhere.",
    "speech": "People may be talking nearby.",
    "laughter": "Someone may be laughing.",
    "baby_crying": "A baby may be crying.",
    "dog": "A dog may be barking nearby.",
    "cat": "A cat may be meowing nearby.",
    "vehicle_horn": "A vehicle horn may have sounded outside.",
    "rain": "It may be raining outside.",
}


class SoundClassificationService:
    """YAMNet-backed environmental sound classification.

    The model is heavy (~4 MB + TF runtime); loading is lazy and happens
    once per process. A lock serialises the lazy load; inference itself is
    thread-safe once loaded.
    """

    def __init__(self):
        self._model = None
        self._class_names: list[str] = []
        self._label_to_category: dict[str, str] = {}
        self._load_lock = threading.Lock()
        self._load_error: str | None = None
        self._loading = False

    # -- lifecycle ---------------------------------------------------------

    @property
    def available(self) -> bool:
        """True once the model and class map have loaded successfully."""
        return self._model is not None and self._load_error is None

    @property
    def load_error(self) -> str | None:
        return self._load_error

    @property
    def loading(self) -> bool:
        """True while a background startup load is in progress."""
        return self._loading

    def start_background_load(self) -> None:
        """Kick off model loading in a daemon thread when sound is requested.

        Loading YAMNet can take a while (TensorFlow import + weights + warm-up).
        Deferring this work keeps the web app responsive for health checks and
        features that do not need sound classification.
        """
        if self._model is not None or self._loading or self._load_error is not None:
            return
        self._loading = True

        def _load():
            try:
                self.ensure_loaded()
            except RuntimeError:
                pass  # load_error recorded; surfaced via status()/capabilities
            finally:
                self._loading = False

        threading.Thread(target=_load, name="yamnet-loader", daemon=True).start()

    def ensure_loaded(self) -> None:
        """Load the model if needed. Raises RuntimeError on failure."""
        if self._model is not None:
            return
        with self._load_lock:
            if self._model is not None:
                return
            try:
                os.environ.setdefault("TFHUB_CACHE_DIR", os.path.abspath(TFHUB_CACHE))
                # Import lazily so the app starts fast and tests without
                # the model still work.
                import tensorflow as tf  # noqa: F401 — presence check
                import tensorflow_hub as hub

                self._load_class_map()
                model = hub.load("https://tfhub.dev/google/yamnet/1")
                # Warm-up inference so the first real request is fast.
                import numpy as np

                model(np.zeros(TARGET_SAMPLE_RATE, dtype=np.float32))
                self._model = model
                self._load_error = None
                logger.info(
                    "YAMNet loaded (%d classes, %d mapped labels)",
                    len(self._class_names),
                    len(self._label_to_category),
                )
            except Exception as exc:  # noqa: BLE001 — surface any load failure
                self._load_error = str(exc)
                logger.exception("YAMNet failed to load")
                raise RuntimeError(f"Sound model unavailable: {exc}") from exc

    def _load_class_map(self) -> None:
        if not os.path.exists(CLASS_MAP_PATH):
            raise RuntimeError(f"Class map not found at {CLASS_MAP_PATH}")
        with open(CLASS_MAP_PATH, newline="", encoding="utf-8") as f:
            self._class_names = [row["display_name"] for row in csv.DictReader(f)]
        self._label_to_category = {}
        for category, labels in CATEGORY_LABELS.items():
            for label in labels:
                if label in self._class_names:
                    self._label_to_category[label] = category
                else:
                    logger.warning("label %r mapped to %r missing from class map", label, category)

    # -- inference ---------------------------------------------------------

    def classify(self, waveform, sample_rate: int, min_score: float | None = None) -> dict:
        """
        Run YAMNet on a mono float32 waveform at `sample_rate`.
        Returns a structured result dict; never raises for model-level
        uncertainty — only for load/decode errors.
        """
        import numpy as np

        self.ensure_loaded()

        if len(waveform.shape) != 1:
            raise ValueError("Waveform must be mono (1-dimensional)")

        # Resample to 16 kHz if needed (linear interpolation; the model
        # tolerates mild resampling artifacts).
        if sample_rate != TARGET_SAMPLE_RATE:
            target_len = int(len(waveform) * TARGET_SAMPLE_RATE / sample_rate)
            x_old = np.linspace(0.0, 1.0, num=len(waveform), endpoint=False)
            x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
            waveform = np.interp(x_new, x_old, waveform).astype(np.float32)

        # Clamp to model range; trim absurdly long inputs.
        waveform = np.clip(waveform, -1.0, 1.0).astype(np.float32)
        max_samples = int(MAX_AUDIO_SECONDS * TARGET_SAMPLE_RATE)
        if len(waveform) > max_samples:
            waveform = waveform[:max_samples]

        started = time.perf_counter()
        scores, _embeddings, _spectrogram = self._model(waveform)
        inference_ms = (time.perf_counter() - started) * 1000.0

        # Mean scores work well for sustained sounds. A short knock can be
        # diluted across the clip, so use its strongest frame instead.
        frame_scores = scores.numpy()
        mean_scores = np.mean(frame_scores, axis=0)
        peak_scores = np.max(frame_scores, axis=0)

        # Aggregate model labels into categories (max label score wins).
        category_scores: dict[str, float] = {}
        for idx, label in enumerate(self._class_names):
            category = self._label_to_category.get(label)
            if category is not None:
                scores_for_label = peak_scores if category in ("knock", "doorbell") else mean_scores
                score = float(scores_for_label[idx])
                if score > category_scores.get(category, 0.0):
                    category_scores[category] = score

        # Radar/Radial timer clips can be scored as generic music for most of
        # the clip. In the supplied sample, Clock evidence precedes an Alarm /
        # Siren burst; a ringing phone instead has strong Ringtone evidence.
        # Use that short frame sequence to classify the timer without turning
        # generic music into a user-facing event.
        clock_indices = [i for i, label in enumerate(self._class_names) if label in ("Clock", "Alarm clock")]
        alarm_indices = [i for i, label in enumerate(self._class_names) if label in ("Alarm", "Siren")]
        ringtone_idx = self._class_names.index("Ringtone") if "Ringtone" in self._class_names else None
        if clock_indices and alarm_indices and ringtone_idx is not None and len(frame_scores) > 1:
            clock_scores = np.max(frame_scores[:, clock_indices], axis=1)
            alarm_scores = np.max(frame_scores[:, alarm_indices], axis=1)
            timer_sequence_score = 0.0
            for frame_idx, alarm_score in enumerate(alarm_scores):
                prior_start = max(0, frame_idx - 10)
                saw_clock = np.any(clock_scores[prior_start:frame_idx] >= TIMER_CLOCK_MIN_SCORE)
                ringtone_score = float(frame_scores[frame_idx, ringtone_idx])
                if (
                    saw_clock
                    and alarm_score >= TIMER_ALARM_MIN_SCORE
                    and ringtone_score < TIMER_RINGTONE_MAX_SCORE
                ):
                    timer_sequence_score = max(timer_sequence_score, float(alarm_score))
            if timer_sequence_score:
                category_scores["timer"] = max(category_scores.get("timer", 0.0), timer_sequence_score)

        if _looks_like_chime(waveform, TARGET_SAMPLE_RATE):
            chime_labels = {
                "Doorbell",
                "Chime",
                "Beep, bleep",
                "Sound effect",
                "Alarm",
                "Alarm clock",
                "Music",
                "Musical instrument",
            }
            chime_evidence = max(
                (
                    float(peak_scores[idx])
                    for idx, label in enumerate(self._class_names)
                    if label in chime_labels
                ),
                default=0.0,
            )
            if chime_evidence >= CATEGORY_MIN_SCORES["doorbell"]:
                category_scores["doorbell"] = max(category_scores.get("doorbell", 0.0), chime_evidence)
                # A short, multi-note chime is a better match than generic
                # alarm or timer classes returned for the same clip.
                category_scores.pop("alarm", None)
                category_scores.pop("timer", None)

        ringing_score = max(category_scores.get("phone", 0.0), category_scores.get("timer", 0.0))
        if ringing_score >= CATEGORY_MIN_SCORES["timer"]:
            # A ringing phone or timer should not also become a doorbell or a
            # generic alarm. Keep explicit fire/smoke/car alarm evidence in
            # its own Alarm category.
            category_scores.pop("doorbell", None)
            explicit_alarm_labels = {
                "Smoke detector, smoke alarm",
                "Fire alarm",
                "Car alarm",
                "Civil defense siren",
            }
            explicit_alarm_score = max(
                (
                    float(mean_scores[idx])
                    for idx, label in enumerate(self._class_names)
                    if label in explicit_alarm_labels
                ),
                default=0.0,
            )
            if explicit_alarm_score < DEFAULT_MIN_SCORE:
                category_scores.pop("alarm", None)

        order = np.argsort(mean_scores)[::-1]
        top_labels = [
            (float(mean_scores[int(idx)]), self._class_names[int(idx)])
            for idx in order[:5]
        ]
        ranked_categories = sorted(category_scores.items(), key=lambda kv: kv[1], reverse=True)
        resolved_min_score = DEFAULT_MIN_SCORE if min_score is None else min_score
        public_scores: dict[str, float] = {}
        for category, score in ranked_categories:
            threshold = (
                CATEGORY_MIN_SCORES.get(category, resolved_min_score)
                if min_score is None
                else resolved_min_score
            )
            if score < threshold:
                continue
            public_category = "ringing" if category in ("phone", "timer") else category
            public_scores[public_category] = max(public_scores.get(public_category, 0.0), score)
        detected = [
            {"category": cat, "score": round(score, 4), "hint": CATEGORY_HINTS.get(cat, "")}
            for cat, score in sorted(public_scores.items(), key=lambda item: item[1], reverse=True)
        ]

        return {
            "model": "yamnet",
            "available": True,
            "inference_ms": round(inference_ms, 1),
            "sample_rate": sample_rate,
            "samples": int(len(waveform)),
            "detected": detected,
            "top_labels": [{"label": label, "score": round(score, 4)} for score, label in top_labels[:5]],
            "min_score": resolved_min_score,
        }

    def status(self) -> dict:
        """Cheap readiness report for the capabilities endpoint."""
        return {
            "available": self.available,
            "loading": self._loading,
            "model": "yamnet",
            "classes": len(self._class_names),
            "categories": list(dict.fromkeys(
                "ringing" if category in ("phone", "timer") else category
                for category in CATEGORY_LABELS
            )),
            "error": self._load_error,
        }


_default: SoundClassificationService | None = None
_default_lock = threading.Lock()


def get_sound_service() -> SoundClassificationService:
    """Process-wide singleton (model loaded once, reused)."""
    global _default
    with _default_lock:
        if _default is None:
            _default = SoundClassificationService()
        return _default
