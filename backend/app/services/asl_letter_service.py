"""Local ASL fingerspelling classifier, based on pvpcoder/ASL-TRANSLATOR."""

from __future__ import annotations

import json
import threading
from pathlib import Path

import numpy as np
import xgboost as xgb

MODEL_DIR = Path(__file__).resolve().parents[2] / "ml_models" / "asl_letters"
NUM_LANDMARKS = 21
TRAINING_ASPECT = 640 / 480
CONFIDENCE_THRESHOLD = 0.8


class ASLLetterInputError(ValueError):
    """The submitted MediaPipe landmarks are incomplete or invalid."""


class ASLLetterService:
    """Load the small XGBoost model on first use and retain it for later frames."""

    def __init__(self) -> None:
        self._booster: xgb.Booster | None = None
        self._labels: list[str] | None = None
        self._lock = threading.Lock()

    def _load(self) -> tuple[xgb.Booster, list[str]]:
        if self._booster is not None and self._labels is not None:
            return self._booster, self._labels
        with self._lock:
            if self._booster is None or self._labels is None:
                booster = xgb.Booster()
                booster.load_model(MODEL_DIR / "asl_model.json")
                booster.set_param({"nthread": 1})
                labels = json.loads((MODEL_DIR / "labels.json").read_text())
                if len(labels) != 26 or set(labels) != set("ABCDEFGHIJKLMNOPQRSTUVWXYZ"):
                    raise RuntimeError("The ASL model does not contain all A–Z labels")
                if booster.num_features() != NUM_LANDMARKS * 3:
                    raise RuntimeError("Unexpected ASL model feature count")
                self._booster, self._labels = booster, labels
        return self._booster, self._labels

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

        # Match pvpcoder's webcam training path: mirror the camera and preserve
        # the 4:3 training geometry for wide or portrait webcams.
        points[:, 0] = 1.0 - points[:, 0]
        if (
            isinstance(image_width, (int, float))
            and not isinstance(image_width, bool)
            and isinstance(image_height, (int, float))
            and not isinstance(image_height, bool)
            and image_width > 0
            and image_height > 0
        ):
            aspect = image_width / image_height
            if aspect > TRAINING_ASPECT:
                points[:, (0, 2)] *= aspect / TRAINING_ASPECT
            elif aspect < TRAINING_ASPECT:
                points[:, 1] *= TRAINING_ASPECT / aspect
        points -= points[0]
        return points.reshape(1, -1).astype(np.float32)

    def predict(self, landmarks: object, image_width: object = None, image_height: object = None) -> dict:
        features = self._features(landmarks, image_width, image_height)
        booster, labels = self._load()
        probabilities = booster.inplace_predict(features)[0]
        order = np.argsort(probabilities)[::-1]
        best = int(order[0])
        confidence = float(probabilities[best])
        return {
            "letter": labels[best] if confidence >= CONFIDENCE_THRESHOLD else None,
            "confidence": round(confidence, 4),
            "bestGuess": labels[best],
            "threshold": CONFIDENCE_THRESHOLD,
            "top": [
                {"letter": labels[int(i)], "confidence": round(float(probabilities[i]), 4)}
                for i in order[:3]
            ],
        }
