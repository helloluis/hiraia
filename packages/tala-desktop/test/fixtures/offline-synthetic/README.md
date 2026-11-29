# Synthetic offline verification fixtures

Authored only for automated tests. No published pack, teacher data, model-generated
teaching text, or private asset was used to create these files. Pack IDs describe
fixture shape, not a curriculum availability claim. Every text/image/export says
synthetic; review state is draft/not reviewed. Filipino is explicitly not built.

38 source/asset files, 210,088 bytes before SHA256SUMS/this note. Twelve schema-required
slides reuse three tiny generated pictures per format, allowing real dedup checks.
PDFs are valid one-page text stand-ins; PPTX contains the synthetic slides/pictures.
They verify transport/storage/export, not original educational PDF/slide quality.
The independent private original-cohort walk supplies that evidence.

Regenerate using `python3 scripts/make-offline-fixture.py` from the desktop package's
parent paths (Pillow 9.4.0 was used to author images). Hosted tests consume committed
bytes and check their manifest hashes; no Pillow installation is needed there.
