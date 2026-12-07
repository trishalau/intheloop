# Optional backend sound-classifier files

The HearHome interface runs YAMNet in the browser using the TensorFlow.js model
files committed under `frontend/public/models/yamnet/`. It does not need this
backend cache and does not send microphone audio to the server.

This folder supports the optional `POST /api/audio/classify` diagnostic route.
If that route is used, the backend downloads the TensorFlow SavedModel from
TensorFlow Hub the first time and caches it under `tfhub_cache/`.

The included `yamnet_class_map.csv` maps YAMNet's 521 output classes to their
official labels. The diagnostic route also needs the backend model weights.

To use the optional diagnostic route, pre-download the cache after installing
backend dependencies:

```bash
cd backend
source .venv/bin/activate  # Windows: .venv\Scripts\activate
python -c "import os; os.environ['TFHUB_CACHE_DIR']=os.path.abspath('ml_models/sound/tfhub_cache'); import tensorflow_hub as hub; hub.load('https://tfhub.dev/google/yamnet/1')"
```

If this optional backend model cannot be downloaded, the diagnostic route is
unavailable. The HearHome interface continues to use its browser model.
