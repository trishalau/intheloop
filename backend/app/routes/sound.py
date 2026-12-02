"""HearHome audio classification routes (Phase 2)."""

import io
import logging
import os
import tempfile

from flask import Blueprint, current_app, request

from app.services.sound_service import get_sound_service
from app.utils.responses import error, ok
from app.utils.validators import MAX_AUDIO_BYTES, validate_audio_file

sound_bp = Blueprint("sound", __name__, url_prefix="/api/audio")
logger = logging.getLogger(__name__)


@sound_bp.post("/classify")
def classify_audio():
    """
    Accept an audio chunk (WebM/opus from MediaRecorder, or WAV),
    decode to mono 16 kHz float32 and run YAMNet classification.

    Request: multipart/form-data with `file` field.
    Response: { status: ok, data: { model, available, inference_ms,
               detected: [{category, score, hint}], top_labels, ... } }
    """
    service = get_sound_service()

    # Model readiness: if a background startup load is still running,
    # wait briefly for it instead of failing the request. Real load
    # failures return an honest 503 — never fake results.
    if not service.available:
        try:
            service.ensure_loaded()
        except RuntimeError as exc:
            return error(str(exc), 503, code="MODEL_UNAVAILABLE")

    if "file" not in request.files:
        return error("No audio file provided", 400)

    file = request.files["file"]
    try:
        validate_audio_file(file)
    except ValueError as exc:
        return error(str(exc), 400)

    # Read into memory with a hard cap (chunks are ~1–2 s of audio).
    blob = file.read()
    if not blob:
        return error("Empty audio file", 400)
    if len(blob) > MAX_AUDIO_BYTES:
        return error("Audio file exceeds 20 MB", 413)

    waveform, sample_rate = _decode_audio(blob, file.mimetype or "", file.filename or "")
    if waveform is None:
        return error(
            "Could not decode this audio. Supported formats: WebM/opus (MediaRecorder), WAV, MP3, M4A, OGG.",
            400,
            code="AUDIO_DECODE_FAILED",
        )

    min_score = _parse_min_score()
    try:
        result = service.classify(waveform, sample_rate, min_score=min_score)
    except RuntimeError as exc:
        return error(str(exc), 503, code="MODEL_UNAVAILABLE")
    except ValueError as exc:
        return error(str(exc), 400)

    return ok(result)


def _parse_min_score() -> float:
    """Optional per-request threshold override (clamped to 0..1)."""
    raw = request.form.get("min_score")
    if raw is None:
        from app.services.sound_service import DEFAULT_MIN_SCORE

        return DEFAULT_MIN_SCORE
    try:
        return max(0.0, min(1.0, float(raw)))
    except ValueError:
        return 0.20


def _decode_audio(blob: bytes, mime: str, filename: str):
    """
    Decode an audio blob to (mono float32 numpy array, sample_rate).
    Returns (None, None) when decoding fails.

    Order: stdlib WAV → PyAV (WebM/opus and anything else; PyAV bundles
    ffmpeg libraries so no system ffmpeg is required) → librosa fallback.
    Audio is processed in memory and never persisted.
    """
    import numpy as np

    # Raw WAV can be decoded without any dependency via the stdlib.
    if mime in ("audio/wav", "audio/x-wav") or filename.lower().endswith(".wav"):
        try:
            import wave

            with wave.open(io.BytesIO(blob), "rb") as w:
                channels = w.getnchannels()
                width = w.getsampwidth()
                rate = w.getframerate()
                frames = w.readframes(w.getnframes())
            if width == 2:
                samples = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0
                if channels > 1:
                    samples = samples.reshape(-1, channels).mean(axis=1)
                return samples, rate
        except Exception:  # noqa: BLE001 — fall through to PyAV
            pass

    decoded = _decode_with_pyav(blob)
    if decoded is not None:
        return decoded
    return _decode_with_librosa(blob)


def _decode_with_pyav(blob: bytes):
    """Decode any container/codec (opus in WebM included) via PyAV in memory."""
    try:
        import av
        import numpy as np

        container = av.open(io.BytesIO(blob))
        chunks = []
        sample_rate = None
        for frame in container.decode(audio=0):
            sample_rate = frame.sample_rate
            array = frame.to_ndarray().astype(np.float32)
            if array.ndim == 2:  # planar: (channels, samples)
                array = array.mean(axis=0)
            else:  # packed: (1, samples * channels) interleaved
                channels = len(frame.layout.channels)
                if channels > 1:
                    array = array.reshape(-1, channels).mean(axis=1)
            chunks.append(array)
        container.close()
        if not chunks:
            return None
        waveform = np.concatenate(chunks)
        return waveform, sample_rate or 16_000
    except Exception:  # noqa: BLE001 — fall back to librosa
        return None


def _decode_with_librosa(blob: bytes):
    try:
        import librosa

        # Write to a temp file because some librosa/ffmpeg paths need a
        # real path with a correct extension sniff.
        suffix = ".webm"
        fd, tmp_path = tempfile.mkstemp(suffix=suffix)
        try:
            os.write(fd, blob)
            os.close(fd)
            waveform, sr = librosa.load(tmp_path, sr=16000, mono=True)
        finally:
            try:
                os.close(fd)
            except OSError:
                pass
            os.unlink(tmp_path)
        return waveform.astype("float32"), sr
    except Exception as exc:  # noqa: BLE001
        logger.info("audio decode failed (%s bytes): %s", len(blob), exc)
        return None, None
