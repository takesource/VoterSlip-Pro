# VoterSlip Pro v5.0 — Performance and QA plan

## Target machine

- 8 GB RAM
- Intel Core i5 (generation and core count must be recorded during benchmarking)
- SSD storage
- Target workload: up to 50,000 cropped voter records per candidate export

## Changes in this release

1. **Bounded PDF import memory:** the importer writes crop metadata to SQLite in batches of 500 and does not retain a Python list containing every crop path for the entire PDF.
2. **Duplicate protection:** SHA-256 is calculated in 2 MiB read chunks; the `imports.file_hash` unique constraint prevents byte-identical PDFs from being imported twice.
3. **Structured metadata:** every import stores district, upazila, union, ward, polling centre, voter area, and gender (`male` / `female`).
4. **Reusable voter data:** candidate profiles are stored separately from imports, so one imported voter list can be used for multiple candidates.
5. **Streaming PDF output:** generation iterates a SQLite cursor instead of fetching all 50,000 image paths into memory.
6. **Atomic output:** the final PDF path is replaced only after the temporary PDF has been successfully saved.
7. **Safer batch names:** district, upazila, union, ward, centre, area, gender and import ID are included to avoid output collisions between distinct imports.
8. **Windows packaging:** PyInstaller builds the Python engine; electron-builder bundles that executable as an extra resource.
9. **Brand assets:** app PNG and Windows ICO icons are included; Noto Sans Bengali font files are bundled with their license notice.

## Benchmark procedure

Run on the target Windows PC with the same sample PDFs and record:

- CPU model and generation
- free RAM before and peak working set during import/export
- PDF source size, page count, DPI, grid rows/columns
- number of nonblank crops
- elapsed import time
- elapsed PDF generation time and output size

Run each workload three times after one warm-up run. Keep source PDFs on the SSD. Test a 1,000-, 10,000- and 50,000-crop workload. Include scans with rotation, blank pages, mixed page sizes, corrupt PDFs and password-protected PDFs.

## Acceptance checks

- Re-importing the exact same PDF returns `duplicate: true` and does not add rows.
- A different PDF is imported with the selected district/upazila/union/ward/centre/area/gender metadata.
- Imported crops remain available after application restart.
- The same import can generate PDFs for two or more saved candidate profiles.
- Batch generation creates distinct output filenames for different import records.
- A failed generation does not replace an existing completed PDF with a partial file.
- Python engine smoke tests pass and the Windows installer launches on a clean Windows 10/11 x64 test machine.

## Limits

The project has not been benchmarked on a real 50,000-voter source PDF in this environment. A universal “zero errors” guarantee is not possible: source PDF quality, Windows security software, permissions, available disk space, Python/Node versions and printer drivers can affect operation. The Windows installer must be built and tested on Windows before production deployment.

## Container smoke measurements (not the target PC)

A local synthetic test run in the development container produced these observations:

- 10,000 unique small JPEG paths: 2,500 A4 pages at 4-up, 4.9 seconds, 13.56 MiB PDF, about 169 MiB process peak RSS.
- 50,000 rows reusing one synthetic JPEG: 12,500 A4 pages at 4-up, 12.33 seconds, 15.07 MiB PDF, about 242 MiB process peak RSS.

These results validate cursor-based generation and output correctness under synthetic conditions only. They are not Windows/Core i5 benchmarks. A real 50,000-voter PDF with 50,000 distinct high-resolution crops can require substantially more disk I/O, CPU time, PDF size and memory.


> Note: Historical benchmark figures in this document describe the prior test setup; they are not a certification of V5.0 performance. Re-run with representative PDFs, image diversity, and target hardware before publishing performance claims.

## v5.3.2 measured full-PDF run

The 111-page sample voter list (1,860 complete text-layer records) was run end-to-end in the development container:

- Import/index: 5.66 s (1,860 / 1,860 serials verified)
- 6-up PDF generation: 25.18 s (310 output pages)
- Output size: 28.11 MiB

Export now rasterizes each source page once and crops voter regions from that cached page image. This avoids the previous per-voter PyMuPDF render loop. Crop geometry is tightened using page-level pixel analysis so cell rules do not reappear in final slips. The values above are container measurements and must not be presented as a Windows-PC guarantee.

