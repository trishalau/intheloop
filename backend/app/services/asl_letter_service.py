"""ASL A–Z handshape classifier trained on the public ASL Alphabet dataset."""

from __future__ import annotations

import json
import threading
from pathlib import Path

import joblib
import numpy as np

MODEL_DIR = Path(__file__).resolve().parents[2] / "ml_models" / "asl_letters"
NUM_LANDMARKS = 21
NUM_FEATURES = NUM_LANDMARKS * 3
CONFIDENCE_THRESHOLD = 0.6


class ASLLetterInputError(ValueError):
    """The submitted MediaPipe landmarks are incomplete or invalid."""


class ASLLetterService:
    """Load the pretrained Random Forest model and scaler once per process."""

    def __init__(self) -> None:
        self._model = None
        self._scaler = None
        self._labels: dict[int, str] | None = None
        self._lock = threading.Lock()

    def _load(self):
        if self._model is not None and self._scaler is not None and self._labels is not None:
            return self._model, self._scaler, self._labels
        with self._lock:
            if self._model is None or self._scaler is None or self._labels is None:
                model = joblib.load(MODEL_DIR / "sign_language_model.pkl")
                scaler = joblib.load(MODEL_DIR / "feature_scaler.pkl")
                metadata = json.loads((MODEL_DIR / "metadata.json").read_text())
                labels = {int(index): letter for index, letter in metadata["label_decoder"].items()}
                if set(labels.values()) != set("ABCDEFGHIJKLMNOPQRSTUVWXYZ"):
                    raise RuntimeError("The ASL model does not contain all A–Z labels")
                if getattr(model, "n_features_in_", None) != NUM_FEATURES:
                    raise RuntimeError("Unexpected ASL model feature count")
                if getattr(scaler, "n_features_in_", None) != NUM_FEATURES:
                    raise RuntimeError("Unexpected ASL scaler feature count")
                self._model, self._scaler, self._labels = model, scaler, labels
        return self._model, self._scaler, self._labels

    @staticmethod
    def _features(landmarks: object, image_width: object, image_height: object) -> np.ndarray:
        if not isinstance(landmarks, list) or len(landmarks) != NUM_LANDMARKS:
            raise ASLLetterInputError("Exactly 21 hand landmarks are required")
        try:
            points = np.asarray(landmarks, dtype=np.float64).reshape(NUM_LANDMARKS, 3).copy()
        except (TypeError, ValueError) as exc:
            raise ASLLetterInputError("Each landmark must contain x, y and z") from exc
        if not np.isfinite(points).all():
            raise ASLLetterInputError("Landmarks must be finite numbers")

        # The model was trained on square ASL alphabet photos. Recreate the
        # same centered square crop from normalized camera landmarks.
        if (
            isinstance(image_width, (int, float))
            and not isinstance(image_width, bool)
            and isinstance(image_height, (int, float))
            and not isinstance(image_height, bool)
            and image_width > 0
            and image_height > 0
        ):
            aspect = image_width / image_height
            if aspect > 1:
                points[:, 0] = (points[:, 0] - (1 - 1 / aspect) / 2) * aspect
                points[:, 2] *= aspect
            elif aspect < 1:
                points[:, 1] = (points[:, 1] - (1 - aspect) / 2) / aspect

        # Match training: wrist-center each point, then scale by palm size.
        points -= points[0]
        palm_scale = float(np.linalg.norm(points[9]))
        if palm_scale <= 1e-8:
            raise ASLLetterInputError("The detected hand landmarks are too close together")
        points /= palm_scale
        return points.reshape(1, NUM_FEATURES).astype(np.float32)

    def predict(self, landmarks: object, image_width: object = None, image_height: object = None) -> dict:
        features = self._features(landmarks, image_width, image_height)
        model, scaler, labels = self._load()
        probabilities = model.predict_proba(scaler.transform(features))[0]
        order = np.argsort(probabilities)[::-1]
        best = int(order[0])
        confidence = float(probabilities[best])
        return {
            "letter": labels[best] if confidence >= CONFIDENCE_THRESHOLD else None,
            "confidence": round(confidence, 4),
            "bestGuess": labels[best],
            "threshold": CONFIDENCE_THRESHOLD,
            "top": [
                {"letter": labels[int(index)], "confidence": round(float(probabilities[index]), 4)}
                for index in order[:3]
            ],
        }
