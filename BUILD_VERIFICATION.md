# VoterSlip Pro v5.3.2 — build and verification

## Checks completed

- Python engine source compilation: passed.
- Python unit tests: **19 passed**.
- Supplied voter-list PDF (`510406_com_1860_male_without_photo_109_2023-10-1(1).pdf`, 111 pages): **1,860 / 1,860** text-layer voter records indexed and serial-verified.
- Crop preview checked against the requested clean sample: Bengali content from serial/name through address retained; cell borders and adjacent voter records excluded; no per-voter image file saved.
- Full supplied-PDF export test at 6-up: **1,860 slips / 310 pages**, 25.18 seconds in the development container, output about 28.11 MiB.
- Import/index timing in the same development environment: 5.66 seconds in the recorded full run.
- ZIP integrity: verify with `unzip -t` after download.

## Checks not completed here

- TypeScript semantic type-check, Vite/Electron frontend build and Windows installer build were not run because `node_modules` is not installed in this environment.
- The timings above are development-container measurements, not a Windows 10/11 performance guarantee.

## Windows build

Use Node.js 20+, npm 10+, Python 3.12 and PowerShell on Windows 10/11:

```powershell
npm install --no-audit --no-fund
npm run typecheck
npm run test:python
npm run dist:win
```

## Existing database note

The new borderless geometry is applied during import. To replace an older import whose saved crop geometry includes borders, back up the application data, delete that old import record in the app, and import the same original PDF again. SHA-256 duplicate protection remains active for imports that are still present.

## Scanned PDF fallback

When a PDF has a usable text layer, voter blocks are detected from serial/name and voter-ID/address content. Image-only scanned PDFs use the grid fallback and require preview verification because text anchors are unavailable.
