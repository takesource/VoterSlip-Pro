## 5.2.0 — Precision Borderless Crop Update

- Render voter crops at 300 DPI for clearer text; save text-layer crops as lossless PNG.
- Use serial-anchored complete voter text blocks when available, with a small safety pad and border-rule suppression.
- Apply restrained contrast/autocontrast and unsharp masking without altering the source PDF.
- Show up to three high-resolution sample crops during import instead of rendering every voter preview.
- Add a configurable storage root; new imports are organized by district, upazila, union, ward, polling centre, gender, and unique PDF hash.
- Preserve SHA-256 duplicate detection and the existing shared voter-data/multiple-candidate workflow.
- Add regression coverage for crop previews and storage-root settings.


## v5.1.0 — Premium workflow improvements
- Candidate profiles can now be edited and saved without creating duplicates.
- Added explicit labels to import, candidate and PDF layout controls.
- Added live slip sample preview alongside the live page grid.
- Added customizable page margins and inter-slip spacing for single and batch PDF output.
- Embedded Noto Sans Bengali regular/bold fonts in the UI to prevent broken Bengali glyph rendering on Windows systems without a suitable system font.
- Added content-bound trimming to remove excess white cell margins from voter crops while retaining a small safety inset from table rules.
- Windows builds explicitly use `--publish never`; the CI workflow uploads the installer as an artifact and does not require `GH_TOKEN`.

## v5.2.1 — Serial-ordered crop reliability

- Text-layer voter records are now indexed by the printed Bengali/ASCII serial number, so candidate slip exports use numeric serial order rather than page visual position.
- Duplicate serials inside one imported PDF stop the import with a clear validation error instead of silently overwriting or mixing voter crops.
- Exact text-layer crops use serial-based filenames (`voter_<serial>.png`) and retain lossless PNG output at 300 DPI.
- Import results report how many crops have serial-verified ordering and how many came from a grid fallback and need review.
- Added regression tests for Bengali serial normalization, out-of-visual-order serial imports, and reusing one import for multiple candidates.

## v5.3.1 — No per-voter crop files
- Manual crop edits now persist crop geometry only; they no longer write voter image files.
- Kept one-time source-PDF archival with SHA-256 duplicate detection.
- Retained up to three temporary crop previews and on-demand crop rendering for slip generation.
- Documented the end-to-end Bengali UTF-8 pipeline and metadata overlays.

## v5.3.2 — Precise crops and faster PDF generation
- Removed cell border lines from the crop geometry itself, not only from preview images; kept Bengali glyphs and full voter address.
- Replaced per-voter blank-check rendering with one page-level raster analysis for text-layer PDFs.
- Replaced per-voter source-page rendering with page-level raster caching during export.
- Reduced multi-up crop rasterization from 144 DPI to 108 DPI and cached repeated Bengali label artwork.
- Kept voter crops memory-only; no per-voter image files are written.
- Added a regression test for edge-rule removal and text-boundary preservation.

## v5.3.3 — Metadata correctness and focused import preview
- Fixed batch PDF metadata forwarding for polling centre, voter area and ward.
- Added an explicit saved-import metadata update action and populated the form from the selected import.
- Removed the full-page crop-grid preview from the Import screen; retained up to three sample voter crops.
- Added batch metadata regression tests.
