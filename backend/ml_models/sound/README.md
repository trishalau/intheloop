# HearHome sound model

The YAMNet model weights (TensorFlow Hub, ~17 MB) are NOT committed to git.

On first `run.py` start (or first test run), the sound service loads
YAMNet from https://tfhub.dev/google/yamnet/1 and caches it in
`tfhub_cache/` in this directory (requires network access once).

The official class map (`yamnet_class_map.csv`, 521 classes) IS committed
so label mapping works offline.

To pre-download manually:
    cd backend && source .venv/bin/activate
    python -c "import os; os.environ['TFHUB_CACHE_DIR']=os.path.abspath('ml_models/sound/tfhub_cache'); import tensorflow_hub as hub; hub.load('https://tfhub.dev/google/yamnet/1')"
