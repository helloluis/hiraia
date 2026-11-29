# Frozen v0.5 voice frontend bridge

The RC-only runtime uses the existing app player and ONNX Runtime React Native 1.24.3.
This Expo module supplies the pinned eSpeak phonemizer, atomic extraction, streaming
SHA-256 integrity checks and process-memory diagnostics. It changes no model weights.

The native source pin is Piper 1.8.0's eSpeak NG commit
724808c5a83f9ef95fdd0db886ba7ba537ff224a. Matching source lives in the original
isolated integration artifact's deps/espeak-ng directory; CMake names it explicitly.
Assets are prepared in the full-app RC artifact build/voice-assets directory.
Candidate ONNX files are native assets; both original R0 files use the app's Metro
asset path and are SHA-256 checked again before inference. No duplicate R0 copy
is packaged in this module.

See /data/hiraia/language-experiments/v05-full-app-rc-20261111/ENGINEERING.md and
acceptance-ledger.json for input compatibility changes, exact pins and scope.
No native module methods accept an unverified model or untrusted file outside
this app's private files directory. Corruption fails closed; rollback is explicit.

## Lean full-app RC3 delivery (2026-11-12)

The separate com.hiraia.app.v05rc package provisions four immutable HTTPS objects through VoiceProvisioner. No voice weights are APK assets. downloads.json pins exact bytes/SHA256/URL; frontend assets and integrity.json stay bundled. Settings displays per-language accepted and R0 sizes, explicit download/resume/pause and selection. A model becomes ready only after exact size and SHA256 pass and an atomic rename. Partial downloads survive app restarts, HTTP206 Content-Range is checked, HTTP200 fallback restarts the partial, and rejected files remain quarantined. Installed models are SHA256-checked before each new ONNX session. No automatic fallback download, no model conversion and no production routing.

Fresh-install offline voice use requires prior provisioning. Text/cards remain usable. Both accepted models and both R0 models remain optional independent downloads. RC2 evidence is preserved in /data/hiraia/language-experiments/v05-full-app-rc-20261111; RC3 checks and delivery are /data/hiraia/language-experiments/v05-lean-rc-20261112. Physical performance remains UNVERIFIED.
