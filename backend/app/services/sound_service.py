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
# Cap incoming audio length to keep inference bounded (~1.5 s of audio
# is one 0.96 s window + hop; longer clips still work but cost more).
MAX_AUDIO_SECONDS = 10.0

# Top-level inference score threshold: below this, we report "uncertain"
# rather than a category. Tuned on the Phase 2 test corpus.
DEFAULT_MIN_SCORE = 0.20

# ---------------------------------------------------------------------------
# Category mapping: user-friendly categories built from official YAMNet
# display_name labels (all verified present in yamnet_class_map.csv).
# ---------------------------------------------------------------------------

CATEGORY_LABELS: dict[str, list[str]] = {
    # Door and visitors
    "doorbell": ["Doorbell"],
    "knock": ["Knock"],
    # Phones and devices
    "phone": ["Telephone", "Telephone bell ringing", "Ringtone", "Telephone dialing, DTMF", "Dial tone", "Busy signal"],
    "alarm": [
        "Alarm",
        "Alarm clock",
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
    # Entertainment
    "music": ["Music", "Singing", "Musical instrument", "Song", "Choir", "Piano", "Guitar", "Drum"],
}

# Plain-language descriptions per category (surfaced in the UI).
CATEGORY_HINTS: dict[str, str] = {
    "doorbell": "Someone may be at the door.",
    "knock": "Someone may be knocking at the door.",
    "phone": "A phone may be ringing.",
    "alarm": "An alarm, timer or buzzer may be going off.",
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
    "music": "Music may be playing nearby.",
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
        """Kick off model loading in a daemon thread at app startup.

        Loading YAMNet takes several seconds (TF import + weights + warm-up);
        doing it eagerly in a background thread means the first user request
        finds the model ready instead of reporting it unavailable.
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

    def classify(self, waveform, sample_rate: int, min_score: float = DEFAULT_MIN_SCORE) -> dict:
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

        # Average scores across frames for clip-level prediction.
        mean_scores = np.mean(scores.numpy(), axis=0)

        # Aggregate model labels into categories (max label score wins).
        category_scores: dict[str, float] = {}
        top_labels: list[tuple[float, str]] = []
        order = np.argsort(mean_scores)[::-1]
        for idx in order[:40]:
            label = self._class_names[int(idx)]
            score = float(mean_scores[int(idx)])
            top_labels.append((score, label))
            category = self._label_to_category.get(label)
            if category is not None:
                if score > category_scores.get(category, 0.0):
                    category_scores[category] = score

        ranked_categories = sorted(category_scores.items(), key=lambda kv: kv[1], reverse=True)
        detected = [
            {"category": cat, "score": round(score, 4), "hint": CATEGORY_HINTS.get(cat, "")}
            for cat, score in ranked_categories
            if score >= min_score
        ]

        return {
            "model": "yamnet",
            "available": True,
            "inference_ms": round(inference_ms, 1),
            "sample_rate": sample_rate,
            "samples": int(len(waveform)),
            "detected": detected,
            "top_labels": [{"label": label, "score": round(score, 4)} for score, label in top_labels[:5]],
            "min_score": min_score,
        }

    def status(self) -> dict:
        """Cheap readiness report for the capabilities endpoint."""
        return {
            "available": self.available,
            "loading": self._loading,
            "model": "yamnet",
            "classes": len(self._class_names),
            "categories": list(CATEGORY_LABELS.keys()),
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
