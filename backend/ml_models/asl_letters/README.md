# A–Z fingerspelling model

The `asl_model.json` XGBoost model and `labels.json` are from
[pvpcoder/ASL-TRANSLATOR](https://github.com/pvpcoder/ASL-TRANSLATOR), used
under the included MIT license. It has 26 output classes (A–Z). The upstream
project treats J and Z as held final handshapes; it does not classify their
full movement paths. It reports 97.9% held-out accuracy on its source dataset,
not live webcam accuracy. Actual recognition varies with signer, framing and
lighting.

The source model uses hand landmarks and no camera frames are persisted. See
the upstream project for model and dataset details.
