# Pilots pages: sources and how to add to them

`/pilots` lists every site where Hiraia has actually been piloted; `/pilots/<slug>` shows one
site's location, photos and any results its school reported. All content lives in
`packages/web/src/data/pilots.ts`; the pages render whatever is there.

While the pages are being assembled they are **unlinked** (no homepage, header, footer or menu
link) and carry `noindex, nofollow` both as `<meta name="robots">` and as an `X-Robots-Tag`
header (`next.config.js`, scoped to `/pilots` paths so the report PDFs are covered). The site
has no sitemap. This is not access control: anyone with a URL can open these pages.

## Pilot inventory (checked 1 December 2026)

| Site | Launched | Phones | Status on the page | Source |
|---|---|---|---|---|
| Calapacuan Elementary School, Subic, Zambales | 23 Sep 2026 | 36 | Results pending | Dev Diary; deployment map |
| Better World Smokey Mountain, Manila (learning centre) | 29 Sep 2026 | 40 | Results pending | Dev Diary; deployment map |
| DaangHari Elementary School, Navotas | 14 Oct 2026 | 50 | Results pending | Dev Diary; deployment map |
| Cornelio Lintawagin Memorial ES, Barangay Paitan, Naujan, Oriental Mindoro | 26 Oct 2026 | 36 | Results reported | Dev Diary; school report (below) |
| Siay National High School, Siay, Zamboanga Sibugay | 6 Nov 2026 | 15 | Results pending | Dev Diary ("Fifth pilot launched", 6 Nov) |

Not listed: planned deployments that have not happened. The homepage deployment map still
marks Siay as planned for 12 November; the later Dev Diary entry says it launched on 6 November.
The pages follow the Dev Diary.

Photos are the Dev Diary's published photos of each site, with the same alt text and caption.

## Cornelio Lintawagin results report

- School's original: `PRE-TEST-POST-TEST.pdf`, 2 pages, 331,469 bytes,
  SHA-256 `4123f1492e716adedaa061c8477554471b56338dc00a43f8a24fbe6754960a10`, received
  1 December 2026. It is not in this repository.
- Published web copy:
  `packages/web/public/pilots/reports/cornelio-lintawagin-grade-4-science-pre-post-test-results-web-copy.pdf`,
  329,517 bytes, SHA-256 `a8546b0f281b658335a539a541c5dc64d790285412fc29095f0e72b12eea0356`.
  Made with `redact-signatures.py` (PyMuPDF 2.0): the two handwritten-signature images on page
  2 are deleted from the file (true redaction, not an overlay), a grey label marks each spot, and
  a one-line notice at the top of page 1 says so. All text, tables, letterhead and logos are
  unchanged (`pdftotext` output differs only by the added labels).
- The report contains class-level results only: no learner names or individual scores. Its
  letterhead footer carries the school's office phone numbers and DepEd email addresses; these
  are not repeated on the web pages.
- `cornelio-lintawagin-report.layout.txt` is `pdftotext -layout` of the web copy. The test
  `packages/web/src/data/pilots.test.ts` parses its tables and checks every published cohort
  figure against it, and checks the PDF's size and SHA-256.

The report gives no test, pilot or report dates, so the page shows only the launch date and the
date the report was received. Mean percentage scores are shown exactly as reported; recomputing
them from the rounded means is off by up to 0.02.

## Adding a site, a report or photos

1. Add or edit the `PilotSite` entry in `pilots.ts`. Keep each school's results on its own page
   and each class as its own cohort; never add a pooled figure.
2. Results need a report from the school. Put the public PDF under
   `packages/web/public/pilots/reports/`, record its bytes and SHA-256, add a `pdftotext -layout`
   extract here, and extend the test to check the new cohorts against it.
3. Photos must already be public Hiraia photos of that site. Do not identify individual children.
4. Run `pnpm exec tsx --test packages/web/src/data/pilots.test.ts` and `pnpm --filter @hiraia/web build`.
