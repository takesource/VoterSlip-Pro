# VoterSlip Pro v5.1 — build and verification

## Checks completed

- Python engine source compilation: passed.
- Python unit tests: 7 passed.
- Candidate profile RPC create/edit test: passed; editing updates the existing ID and does not create a second row.
- Real supplied voter-list PDF test (`510406_com_1860_male_without_photo_109_2023-10-1(1).pdf`, 111 pages): automatic layout/text-anchor detection imported exactly **1,860 named voter records** and skipped cancelled boxes without a `নাম:` anchor. Test ran at 90 DPI in about 9 seconds.
- Duplicate-import test on the same source PDF: second import was blocked by the SHA-256 file hash.
- Full PDF generation test: generated 1,860 slips across 465 A4 pages in about 4 seconds; output file was non-empty (about 14.6 MB).
- TypeScript syntax diagnostics: no JSX/TypeScript parser syntax errors were reported.

## Checks not completed here

- `npm install` timed out in this environment, so full TypeScript semantic type-check and Vite/Electron frontend build could not be completed here.
- A Windows 10/11 NSIS installer build was not run here. The GitHub Actions workflow is configured to run the build on `windows-2022` and upload the resulting installer as an artifact.

## Windows build

Use Node.js 20+, Python 3.12 and PowerShell on Windows 10/11:

```powershell
npm install --no-audit --no-fund
npm run typecheck
npm run test:python
npm run dist:win
```

`dist:win` passes `--publish never`, so creating the installer does not require `GH_TOKEN`. GitHub Release publishing is a separate operation and is not part of the installer build.

## Crop fallback note

When a PDF has a usable text layer, the importer uses the voter serial/name anchors to crop only actual voter cells and skip cancelled boxes. For image-only scanned PDFs without a text layer, it falls back to orientation-based grid detection; those imports should be checked in the review/preview workflow because text-anchor filtering is not available.
