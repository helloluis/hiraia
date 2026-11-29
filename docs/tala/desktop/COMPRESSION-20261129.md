# Offline materials: measured compression, 29 November 2026

These are copy-only measurements for the offline candidate. No production library
file, teacher upload or published installer was changed. No loss of image samples,
rasterization, downsampling, text normalization or model call was used.

## Eight published PDF samples

Inputs are the release owner's manifest-verified export, `tala-offline-inputs-20261129`,
SHA256SUMS `a476f386fbe50698743e37be08c212ed8302371edce5c38fdae37921670548a4`.
They include EN/FIL Science G5, the largest Science G9 guides (including the
`needs_work` Filipino draft), EN/FIL Math G5, and two lesson-plan PDFs. Original
draft/provenance text is preserved; optimization does not approve the content.

| Sample | Original bytes | Lossless candidate bytes | Saved |
|---|---:|---:|---:|
| Math G5 EN plans | 87,051 | 78,261 | 10.10% |
| Math G5 EN guide | 1,901,981 | 1,717,261 | 9.71% |
| Math G5 FIL guide | 2,040,893 | 1,851,023 | 9.30% |
| Science G5 EN plans | 139,606 | 127,378 | 8.76% |
| Science G5 EN guide | 2,989,079 | 2,695,895 | 9.81% |
| Science G5 FIL guide | 3,158,966 | 2,851,803 | 9.72% |
| Science G9 EN guide | 3,981,561 | 3,592,522 | 9.77% |
| Science G9 FIL guide | 4,217,079 | 3,806,687 | 9.73% |
| **Total** | **18,516,216** | **16,720,830** | **9.70%** |

Gzip level 9 of these candidate files totals **15,321,630 bytes**. That is a
transport measurement; the installed logical PDFs remain 16,720,830 bytes.
It is not a whole-library projection or a new hosted export.

The script uses pikepdf 10.18.3 / qpdf 12.4.2, Flate recompression level 9 and
compressed PDF objects. [qpdf documents these lossless options](https://qpdf.readthedocs.io/en/stable/cli.html#recompress-flate);
the script leaves content normalization and lossy image optimization disabled.
Compression plus its initial decoded-stream inspection took 0.015–3.390 seconds per
sample; subsequent full decoded-stream inspection took 0.034–0.755 seconds. Peak
RSS for the isolated Python compression/inspection worker was 28,520–42,464 KiB on Linux.
Those are workstation measurements, not Android decompression benchmarks.

Every output passed PDF syntax checks. Decoded streams/images, page order/boxes,
document metadata, links and extracted Unicode text matched. All **148 pages**
rendered identically at 96 dpi in Poppler, with **24 additional comparisons** at
200 dpi (first, middle, last page per sample). No native Acrobat, macOS Preview or
Android-reader reopening has been performed yet. Full per-file hashes, timings,
memory and pixel hashes are in
[the measured receipt](evidence/offline-compression-samples-20261129.json).

A preceding PNG-predictor experiment on the G5 EN guide found **zero image streams
that became smaller**, and saved only 11,599 bytes through PDF object compression.
Its raw receipt accidentally labelled a zlib-wrapped transfer count as gzip; both
the raw and explicitly corrected receipt are retained outside source. The PDF and
quality comparisons were unaffected. That experiment is not the table above.

## Whole-set measurements reused from the release owner

No new production scan was performed. The current published inventory is 214
language editions (Science 103 EN + 99 FIL, Mathematics 6 EN + 6 FIL), not every
target week. All 214 guide PDFs total 643,933,893 bytes; 94.7% is already-compressed
lossless slide pictures. No duplicate image streams were found within those guides.
Whole-category gzip level 9 measured 579,791,674 bytes for a 644,106,240-byte guide
tar; xz level 6 measured 562,691,336 bytes. These are transport-only measurements
on the originals and cannot establish the whole-library optimized PDF size.

The strongest existing exact deduplication result is shared slide illustrations:
5,346 occurrences total 80,917,129 bytes, but only **574 unique files / 13,502,814
bytes**. The new manifest/downloader identifies actual payloads by SHA-256 so it
can retain one verified copy per account/device. It does not count a manifest or
thumbnail as a complete deck. Whole-PPTX tar gzip measured 94,876,169 bytes from
119,244,800 bytes; xz measured 37,324,404 bytes. PPTX is already ZIP, so that result
must not be described as ordinary per-file compression or promised for an
individual download.

## Product decision and remaining verification

Use content-hash deduplication and the measured per-file JSON gzip transport
for selected packs, with bounded decoding and identity-offset resume;
do not fetch a whole-library archive or add PDF/PPTX exports to installers.
Browser [Compression Streams](https://developer.mozilla.org/en-US/docs/Web/API/Compression_Streams_API)
and Node support gzip. The Android adapter is implemented and compiles, but still
needs native qualification. No whole-pack product transport is introduced.

The lossless PDF candidates show modest, repeatable savings. They are retained
copies for the packs/release owners to review; current original file hashes stay
authoritative. Further whole-set PDF optimization, Android memory/time and native-reader quality
checks remain pending. Interrupted compressed transfers and identity resume pass
in the real Chromium walk; they are not yet native Android evidence. The release
owner's final bundle-size answer and published-guide contents/sample-link answer
remain separate delivery items.
