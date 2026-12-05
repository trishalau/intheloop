# ASL alphabet model

This folder bundles the Random Forest classifier, feature scaler, and label
metadata from [harshittt15/sign-language-translator](https://github.com/harshittt15/sign-language-translator).
The upstream project identifies its license as MIT. Its model was trained on
MediaPipe hand landmarks extracted from the public ASL Alphabet image dataset.
The upstream README reports 97.9% held-out image accuracy; it also says live
webcam accuracy is lower and has not been measured. That figure is not a
promise of accuracy for this app or for a particular signer.

The runtime applies a centered square crop transform, wrist centering, palm
scale normalization, and the bundled scaler before classification. The app
uses the chart's ASL letter labels. J and Z are static handshape predictions;
the model does not recognize the full movement paths shown in the chart.

Model license: MIT, as declared by the upstream repository. Upstream author:
harshittt15. Model files are provided as-is. See the linked repository for
training details and limitations.
