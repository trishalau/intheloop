"""Real YAMNet inference tests for HearHome (Phase 2).

These run the actual pretrained model against generated audio signals.
They are file-based automated tests — distinct from real-device microphone
tests, which must be run manually in a browser.

The synthesized fixtures are genuine audio signals (decaying bell bursts,
beeps, filtered noise) — not fake labels. Expected outcomes are based on
the acoustic character of each signal: YAMNet should score telephone/alarm
classes highly for tonal signals and noise-like classes for noise bands.
"""

import math
import os
import struct
import wave

import numpy as np
import pytest

os.environ.setdefault("TFHUB_CACHE_DIR", os.path.abspath("ml_models/sound/tfhub_cache"))

FIXTURES = "tests/fixtures"


def write_wav(path, samples, sr=16000):
    with wave.open(path, "w") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32767)) for s in samples))


def bell(freq, dur, decay, sr=16000):
    n = int(sr * dur)
    return [math.exp(-decay * i / sr) * math.sin(2 * math.pi * freq * i / sr) for i in range(n)]


@pytest.fixture(scope="module")
def service():
    from app.services.sound_service import get_sound_service

    svc = get_sound_service()
    svc.ensure_loaded()
    return svc


@pytest.fixture(scope="module")
def fixtures():
    """Generate the audio fixtures once for this module."""
    os.makedirs(FIXTURES, exist_ok=True)
    # Two-tone doorbell chime (E5 then G#5, decaying)
    write_wav(f"{FIXTURES}/doorbell_two_tone.wav", bell(659, 0.5, 6) + bell(831, 0.8, 5))
    # Alternating 880/1760 Hz beeps (alarm/telephone-like)
    n = int(16000 * 2.0)
    beeps = [0.4 * math.sin(2 * math.pi * (880 if (i // 1600) % 2 == 0 else 1760) * i / 16000) for i in range(n)]
    write_wav(f"{FIXTURES}/alarm_beeps.wav", beeps)
    # 440 Hz sustained tone (telephone-like)
    write_wav(f"{FIXTURES}/tone_440hz.wav", [0.5 * math.sin(2 * math.pi * 440 * i / 16000) for i in range(16000)])
    # Lowpassed noise band (water-like)
    import random

    random.seed(42)
    n = int(16000 * 1.5)
    raw = [0.3 * random.uniform(-1, 1) for _ in range(n)]
    out = []
    for i, v in enumerate(raw):
        out.append(0.85 * (out[i - 1] if i > 0 else 0) + 0.15 * v)
    write_wav(f"{FIXTURES}/noise_band.wav", out)
    return FIXTURES


def load_wav(path):
    import librosa

    wav, sr = librosa.load(path, sr=16000, mono=True)
    return wav.astype(np.float32), sr


class TestModelLoading:
    def test_model_loads_with_521_classes(self, service):
        assert service.available
        assert len(service._class_names) == 521

    def test_all_mapped_labels_exist(self, service):
        from app.services.sound_service import CATEGORY_LABELS

        for category, labels in CATEGORY_LABELS.items():
            for label in labels:
                assert label in service._class_names, f"{label!r} (category {category!r}) missing from class map"

    def test_every_category_has_a_hint(self, service):
        from app.services.sound_service import CATEGORY_HINTS, CATEGORY_LABELS

        # Internal categories merged into public ones (phone/timer → ringing)
        # map to the public hint; everything else has its own.
        public = {c for c in CATEGORY_LABELS} - {"phone", "timer"}
        for category in public:
            assert category in CATEGORY_HINTS
        assert "ringing" in CATEGORY_HINTS


class TestRealInference:
    """Each test runs actual model inference and records outcomes."""

    def test_sustained_tone_scores_tonal_classes(self, service, fixtures):
        """440 Hz tone → YAMNet should score telephone/tonal classes high."""
        wav, sr = load_wav(f"{fixtures}/tone_440hz.wav")
        result = service.classify(wav, sr)
        labels = [t["label"] for t in result["top_labels"]]
        scores = [t["score"] for t in result["top_labels"]]
        # Honest expectation: a pure tone matches Telephone/Dial tone/
        # Busy signal/Alarm family. Record actual result.
        print(f"tone_440hz top labels: {list(zip(labels, scores))}")
        tonal = {"Telephone", "Dial tone", "Busy signal", "Alarm", "Sine wave", "Sound effect"}
        assert any(label in tonal for label in labels), f"unexpected labels: {labels}"
        assert max(scores) > 0.1

    def test_alarm_beeps_score_alarm_or_phone(self, service, fixtures):
        from app.services.sound_service import _looks_like_chime

        wav, sr = load_wav(f"{fixtures}/alarm_beeps.wav")
        assert not _looks_like_chime(wav[:sr], sr)
        result = service.classify(wav, sr)
        labels = [t["label"] for t in result["top_labels"]]
        print(f"alarm_beeps top labels: {labels}")
        alarm_family = {"Alarm", "Telephone", "Dial tone", "Busy signal", "Buzzer", "Sine wave", "Sound effect", "Beep, bleep"}
        assert any(label in alarm_family for label in labels), f"unexpected labels: {labels}"

    def test_doorbell_two_tone_is_classified(self, service, fixtures):
        """Two-tone chime should map to doorbell even if YAMNet calls it a beep."""
        wav, sr = load_wav(f"{fixtures}/doorbell_two_tone.wav")
        result = service.classify(wav, sr)
        assert result["model"] == "yamnet"
        assert result["available"] is True
        assert 0 < result["inference_ms"] < 5000
        assert len(result["top_labels"]) == 5
        assert any(d["category"] == "doorbell" for d in result["detected"])
        print(f"doorbell_two_tone: {[t['label'] for t in result['top_labels']]}")

    def test_noise_band_scores_water_or_noise(self, service, fixtures):
        wav, sr = load_wav(f"{fixtures}/noise_band.wav")
        result = service.classify(wav, sr)
        labels = [t["label"] for t in result["top_labels"]]
        print(f"noise_band top labels: {labels}")
        noise_family = {"Water", "Pink noise", "Noise", "White noise", "Waterfall", "Ocean", "Stream"}
        assert any(label in noise_family for label in labels), f"unexpected labels: {labels}"

    def test_silence_produces_no_detections(self, service):
        wav = np.zeros(16000, dtype=np.float32)
        result = service.classify(wav, 16000)
        # Silence must not produce confident household categories.
        assert result["detected"] == [] or all(d["score"] < 0.5 for d in result["detected"])

    def test_resampling_from_44100(self, service):
        """Device sample-rate differences: 44.1 kHz input must be handled."""
        n = 44100
        wav = np.array([0.5 * math.sin(2 * math.pi * 440 * i / 44100) for i in range(n)], dtype=np.float32)
        result = service.classify(wav, 44100)
        assert result["sample_rate"] == 44100
        assert result["available"] is True

    def test_stereo_rejection(self, service):
        import numpy as np

        with pytest.raises(ValueError):
            service.classify(np.zeros((16000, 2), dtype=np.float32), 16000)


class TestPredictionFiltering:
    def test_min_score_threshold_filters(self, service):
        wav = np.array([0.5 * math.sin(2 * math.pi * 440 * i / 16000) for i in range(16000)], dtype=np.float32)
        low = service.classify(wav, 16000, min_score=0.995)
        high_cut = service.classify(wav, 16000, min_score=0.001)
        assert len(low["detected"]) <= len(high_cut["detected"])
        # Above the max observed score (0.991 for Telephone on this tone),
        # nothing should survive the filter.
        assert low["detected"] == []

    def test_scores_are_reported_not_probabilities(self, service):
        wav = np.array([0.5 * math.sin(2 * math.pi * 440 * i / 16000) for i in range(16000)], dtype=np.float32)
        result = service.classify(wav, 16000)
        for item in result["top_labels"]:
            assert 0.0 <= item["score"] <= 1.0
