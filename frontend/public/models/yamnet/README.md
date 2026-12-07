# HearHome YAMNet browser model

These static files are Google's pretrained YAMNet TensorFlow.js model. The
frontend loads them locally and saves the model in browser IndexedDB when
available, so HearHome does not need the Render sound-classification route.

- Model: [Google YAMNet on Kaggle Models](https://www.kaggle.com/models/google/yamnet)
- License: Apache License 2.0 (see `LICENSE.txt`)
- Input: mono, 16 kHz audio waveform with values in `[-1, 1]`
- Outputs: frame scores for 521 AudioSet sound labels
- Class names: `yamnet_class_map.csv`, from the TensorFlow Models YAMNet
  release

The frontend converts captured microphone chunks to mono 16 kHz audio, runs
YAMNet in the browser and applies HearHome's sound categories and alert rules.
Audio chunks are not sent to the backend.
