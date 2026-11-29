# Offline material transport candidate

This is offline candidate source, not published behavior. The original
published files and their hashes remain authoritative. The shared API proposal is
`offline-gzip-api-proposal.patch`; the release owner authorized its exact local
integration in bridge 644b24a5. Final shared integration stays with that owner. It extends only the already reviewed new offline asset
route, not the existing pack routes, visibility or integrity rules.

- `encoding=identity` (default): original decoded bytes, same content type and
  logical offset behavior as the candidate already implements.
- `encoding=gzip`: `application/gzip`, with no `Content-Encoding`; offset must be
  zero. Unknown values and a nonzero gzip offset are rejected by the API schema.
- Only JSON between 1 KiB and 4 MiB is eligible. Original images, WOFF2, PDF and
  PPTX remain identity transfers. They already contain compressed data; there is
  no general promise that recompressing them helps.
- Server reads through the same manifest/variant and `readAsset` verifier before
  compressing at gzip level 9 (no filename, zero timestamp). Both answers remain
  private. Neither a bare hash nor compression enables cross-pack/draft access.
- Clients without the standard streaming decoder request identity. Otherwise,
  eligible initial transfers request gzip and check the response type. Resume
  always requests an identity suffix at the **decoded** persisted chunk offset.
  There is no compressed-offset resume or archive format.
- Decoder input is bounded and fed with backpressure in 256-byte compressed
  pieces. Output cannot exceed the manifest size. Truncation, CRC errors, trailing
  garbage and additional nonempty output fail. An extra empty gzip member is
  rejected by the tested Chromium/Electron Node 24 decoder but accepted by
  Node 22 without changing decoded bytes; universal single-member rejection is
  not a contract. Exact decoded size and SHA-256 are
  required before committing a saved material. Encrypted resumable staging is
  partial data, never a complete/saved material on the strength of transport alone.
- A failed update leaves the last verified copy available. It does not overwrite
  an exported file. Compression never executes content or changes content text.

Two real unchanged English sample viewers, measured locally on Node 24.21.0:

| Viewer | Logical bytes | Per-file gzip-9 | Whole-pack gzip-9 |
| --- | ---: | ---: | ---: |
| Science G5 T2 W10 | 305,131 | 219,534 | 219,651 |
| Mathematics G5 T2 W10 | 2,274,980 | 2,075,294 | 2,071,945 |

The measured whole-pack alternative uses length-framed original bytes. It was
117 bytes larger for Science and only 3,349 bytes smaller for Mathematics, so it
does not justify an archive or replacing valid cross-pack files. These figures
compress every payload for comparison; **the selected product rule compresses
only eligible JSON**, not every payload represented in the table.

The two viewers share 91,888 bytes of original fonts. Deduplication removes those
repeated payloads, not the material manifests. The JSON subset is 157,053 decoded
bytes / 38,455 gzip bytes; four WOFF2 files grow from 91,888 to 91,995 bytes if
compressed. Whole-pack Node decompression took 1.03 / 6.92 ms. The measured Node
process peaked at 149,152 KiB RSS including TypeScript and source construction;
that is not a decoder-only or Android memory claim.

The owner's whole-library inventory and the separate eight-PDF lossless study
(9.70% smaller, extracted content and 172 render comparisons unchanged) remain
separate evidence. No production PDF original was rewritten, no whole library
was rescanned here, and no optimized derivative is published by this proposal.


The one-line API query delta is now authorized and applied locally (owner 644b24a5;
patch SHA-256 bac88ac7d2c732333356672b941c1af2cffa3d3c13a0e09b1ad0f37f4171267f).
Browser integration run 8 passes 24 checks with gzip enabled, including the decoded
65,536-byte partial resumed as an identity suffix after cold restart. Final shared
integration remains with the release owner. No production routes changed.


## Selected transport, current Chromium measurement

The real bounded decoder was measured separately on just the selected JSON
payloads: Science 110,409 → 31,129 B, Mathematics 46,644 → 7,326 B. Five decode
iterations each gave medians 3.0 / 0.9 ms; every original SHA-256 matched. All six
malformed/over-size controls were rejected, including an 8 MiB stream declared
as 1 KiB that yielded zero bytes. Chromium 159.0.8154.6 on Linux reported precise
JS heap peak 3,906,817 B; 10 ms process-tree RSS sampling measured 309,472 KiB
baseline and 331,620 KiB peak (shared pages can count more than once; the peak
also includes negative controls). This is not Android memory evidence. The
private raw receipt is transport-browser-json.json in the transport handoff; its
sanitized numeric results are included in the candidate's local verification JSON.

The current real-cohort browser walk passes 27/27, including all 98 slides and
the worker upgrade/kill path. Native Windows/macOS and Android decode/runtime
qualification remain pending. Android source uses native streaming SHA-256 and
64 KiB export chunks; its compile tests do not prove device memory behavior.
