"""Make the public web copy of the Cornelio Lintawagin results report.

Usage: python redact-signatures.py ORIGINAL.pdf OUTPUT.pdf   (needs PyMuPDF; used 2.0)

Deletes the two handwritten-signature images on page 2 (image xrefs 39 and 40 in the
original) via a true redaction, labels each spot and adds a one-line notice on page 1.
Text, tables, letterhead and logos are left untouched. See README.md for hashes.
"""
import sys, pymupdf
src, out = sys.argv[1], sys.argv[2]
doc = pymupdf.open(src)
p = doc[1]
targets = {39: None, 40: None}
for img in p.get_images(full=True):
    if img[0] in targets:
        targets[img[0]] = p.get_image_rects(img[0])[0]
assert all(targets.values()), targets
for xref, r in targets.items():
    p.add_redact_annot(r, fill=False)
p.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_REMOVE,
                   graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
                   text=pymupdf.PDF_REDACT_TEXT_NONE)
# visible labels where the signatures were
for xref, r in targets.items():
    p.insert_text((r.x0, r.y0 + r.height * 0.55), "[handwritten signature removed for web publication]",
                  fontsize=7, fontname="helv", color=(0.35, 0.35, 0.35))
# page-1 header notice
doc[0].insert_text((36, 14), "Web copy published by Hiraia: handwritten signatures removed (page 2); all other content unchanged.",
                   fontsize=7, fontname="helv", color=(0.35, 0.35, 0.35))
doc.set_metadata({**doc.metadata, "subject": "Web copy: handwritten signatures removed"})
doc.save(out, garbage=4, deflate=True, clean=True)
print("pymupdf", pymupdf.__version__)
