# VoterSlip Pro 5.3 — Source-PDF Edition

Desktop application for importing voter-list PDFs, storing the import geography and gender metadata, maintaining reusable candidate profiles, and generating printable voter-slip PDFs.

## Important data model

- Each imported PDF is identified by a SHA-256 hash. The same byte-identical PDF is rejected on a second import, regardless of the metadata entered on the second attempt.
- Every import stores district, upazila, union, ward, polling centre, voter area, gender, page count and crop count in SQLite.
- Voter crop geometry is stored in SQLite. New imports do not save a separate permanent image file for each voter; the original PDF is retained once and crops are rendered on demand.
- Candidate profiles are stored separately. The same saved import can therefore be selected repeatedly to generate slips for different candidates without importing the voter PDF again.
- Male and female voter PDFs are separate imports and can be selected or batch-generated independently.

## Windows build requirements

- Windows 10/11 x64
- Node.js 20 LTS or newer and npm 10+
- Python 3.11 x64 (Add Python to PATH)
- Internet access for the first dependency installation

## Build from source

Open PowerShell in the project folder:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\setup-windows.ps1
.\scripts\build-windows.ps1
```

The NSIS installer is written to `dist-installer/`.

For development:

```powershell
.\.venv\Scripts\Activate.ps1
npm run dev
```

This starts Vite and the Electron desktop shell together. Keep the terminal open while testing.

## Performance and reliability notes

- Import writes crop rows in batches of 500 rather than retaining every crop record in a large Python list.
- PDF generation streams SQLite rows instead of calling `fetchall()` for all 50,000 images.
- SQLite uses WAL, foreign keys, a bounded page cache and memory mapping.
- The packaged Python engine is built as a PyInstaller one-file executable and bundled as an Electron extra resource.
- Output PDFs are written to a temporary file and moved into place after successful generation.

No software can honestly be guaranteed error-free on every Windows PC or every input PDF. Before production use, run the included build on the target Windows machine and benchmark representative PDFs (including scanned, rotated, encrypted, corrupt and unusually large files). Always keep a backup of the application data folder.

## GitHub automatic Windows build

The repository includes `.github/workflows/windows-build.yml`. Push to `main`/`master` or run it manually from the Actions tab. The workflow installs Node/Python dependencies, performs source checks, builds the Windows NSIS installer, and uploads the `.exe` as a 30-day artifact. Pushing a tag such as `v5.0.1` also publishes a GitHub Release with the installer attached.

See `GITHUB-সহজ-নির্দেশনা.md` for non-technical upload instructions. Never commit real voter PDFs, images, or databases.


## V5.0 quality and validation

V5.0 includes stricter PDF page-size validation, candidate asset checks, batch-level failure reporting, and batch voter-area/ward overrides. Run `npm run check` after installing Node dependencies, and run `python -m unittest discover -s tests -v` for the Python engine tests. A Windows installer must be built and tested on Windows (the included GitHub Actions workflow does this). Passing source checks does not certify zero defects or replace tests with representative voter PDFs and printers.


## Windows GitHub Actions build note

The Windows workflow deliberately does not enable `actions/setup-node` npm caching.
That cache requires a committed `package-lock.json`, while this source package
uses `npm install` and does not ship a lockfile. The workflow installs dependencies
with `npm install --no-audit --no-fund` after setting up Node.js, avoiding the
`Dependencies lock file is not found` setup failure.

Slip generation uses the immutable geographic metadata stored with each imported
PDF (district, upazila, union, ward, polling center, voter area and gender).
Single PDF generation uses the latest explicitly entered centre, voter-area and ward overrides. Batch exports use each import record’s own saved metadata, so one list cannot accidentally relabel another.

## v5.1 premium workflow additions

- Candidate profiles can be edited in place; editing updates the existing profile ID rather than inserting a duplicate.
- The main navigation and core import/candidate/generation labels have a বাংলা/English switch.
- Bengali UI text uses bundled Noto Sans Bengali fonts, while PDF output embeds the bundled Noto Sans Bengali font.
- The slip-generation panel includes a live A4 grid and sample slip preview, plus page-size, per-page count, page-margin and inter-slip-gap controls.
- Import records remain strictly scoped to their original district/upazila/union/ward/polling-centre/voter-area/gender metadata. Batch generation creates a separate PDF per selected import.
- PDF voter-cell crops are trimmed to printed content after excluding the grid inset, reducing blank margins and visible cell borders.

## Reusable voter-slip templates

- Candidate profiles can save a PNG, JPG or WEBP slip background. The template is reused for every voter in that candidate's PDF output.
- Drag the voter crop and the polling-centre, voter-area and ward text boxes over the uploaded template; each layer's position is saved with the candidate.
- Landscape templates switch output pages to landscape and the page grid chooses the closest-fitting cell arrangement. The 4/6/8/10 slip choices, page margins and gaps remain configurable.
- Single-list output can override the centre, voter area and ward text. Batch output continues to use each import's saved geographic metadata.
- Import-form geographic fields suggest values already present in imported records while still accepting new locations.
- Existing candidate databases are migrated automatically to store template paths and layout data.
- PDF output supports 1, 4, 6, 8 and 10 slips per page, plus legacy 2-up layouts.
- Bengali candidate and template text is rendered with the bundled Noto Sans Bengali font through PyMuPDF `insert_htmlbox` / MuPDF HarfBuzz shaping. Direct `insert_textbox` glyph placement is not used for visible Bengali labels.

## Windows build

Use Node.js 20+, Python 3.12 and PowerShell on Windows 10/11:

```powershell
npm install --no-audit --no-fund
npm run typecheck
npm run test:python
npm run dist:win
```

The installer command passes `--publish never`. It creates a local NSIS installer and does not require `GH_TOKEN`. The GitHub Actions workflow uploads the generated installer as a build artifact; publishing a GitHub Release is intentionally separate.

### Automatic voter-cell detection

For text-layer PDFs, the importer uses the position of the serial number and `নাম:` label to identify the exact voter cell. Cancelled cells that contain a serial but no name label are skipped. On the supplied 111-page sample PDF this produced 1,860 voter crops and rejected the repeated import by SHA-256. Scanned image-only PDFs use a grid fallback and should be checked before printing.


## Precision voter cropping update

For landscape PDFs with an extractable text layer, the importer detects complete voter text blocks using the serial/name anchor and voter-ID pattern. It stores each crop rectangle and serial as metadata, and renders a lossless borderless crop only when a sample preview or final slip is needed. Crops are ordered by voter serial. Cancelled or incomplete blocks without a voter ID / multi-line record are skipped. Image-only scans and manually configured grids continue to use the grid fallback.

The crop geometry is saved relative to the original PDF page. Existing manual adjustment remains available through the import crop adjustment action; it re-renders the selected crop from the archived source PDF. This current adjustment control accepts page-relative geometry values rather than a drag-and-drop visual editor.

Validation on the supplied 111-page sample: text-block detection found 1,860 voter blocks across 109 pages; page 98 contains 17 complete voter blocks and skips the cancelled 1716 entry. A sample crop is rendered on demand as PNG with no cell border and a small safety margin.


## Precision crop update (v5.2.0)

- Voter text blocks are rendered at 300 DPI; vector PDF text remains sharp and PNG output is lossless.
- Borderless processing trims paper whitespace, removes long edge rules, and applies restrained contrast/sharpening.
- Import preview shows one actual voter crop sample.
- Choose a storage folder/drive before importing. New imports are arranged as `District/Upazila/Union/Ward/Polling-Centre/Gender/PDF-hash/`, with the original source PDF stored once; crop rectangles are kept in SQLite.
- SHA-256 duplicate detection remains global: selecting the same PDF again will not create another import.
- Existing imported files are not moved when the storage drive changes; the selected location applies to future imports.

Run the Python regression suite with `npm run test:python`. A Windows installer build still requires `npm install` and the Windows resource preparation workflow described above.

### Precision-crop compatibility note

The serial-anchored crop path requires an extractable PDF text layer (as present in the supplied Election Commission PDF). Image-only/scanned PDFs use the existing geometric grid fallback; they do not yet receive OCR-based serial recognition. Always inspect the small sample preview before importing a new PDF layout. No image-processing method can promise zero errors for every differently generated PDF without validation against that file's layout.

## V5.3 — Source-PDF workflow (metadata-only voter records)

- Import archives the original PDF once and stores only voter page/rectangle/serial metadata in SQLite. It no longer writes one image file per voter.
- Slip generation renders each voter rectangle directly from the archived source PDF as the output is built. This keeps disk usage and import work lower while retaining the original list as the single source of truth.
- SHA-256 uniqueness remains enforced by SQLite. Identical source files are detected as duplicates and are not imported a second time.
- Python source files and database text values are UTF-8; visible Bengali output uses the bundled Noto Sans Bengali font and MuPDF HTMLbox/HarfBuzz shaping.
- Import uses low-resolution blank-cell probes; high-resolution voter image rendering is deferred until slip generation.

Existing databases containing saved crop images remain supported by the generator. New imports use the metadata-only workflow. Keep the archived original PDF in the configured data folder; slip generation depends on it.

## Crop storage and Bengali UTF-8 policy

- The original voter-list PDF is archived once per unique file (SHA-256 deduplication).
- Voter entries store only page number, serial/order, and normalized crop geometry in SQLite. Individual voter crop images are **not** written to disk during import or manual crop adjustment.
- The import screen renders one temporary high-resolution voter crop preview directly from the original PDF. Temporary preview bytes are discarded after the response.
- Candidate-slip generation renders voter images on demand from the saved original PDF and stored crop geometry.
- Polling centre, voter area, ward number, and election date are editable software fields and are overlaid on the slip template. Election date is stored with the candidate profile.
- Python standard input/output uses UTF-8, JSON responses use `ensure_ascii=False`, SQLite text is stored as Unicode, and bundled Noto Sans Bengali fonts are used for PDF output. Do not encode Bengali text through a legacy ANSI/code-page conversion.

## v5.3.2 — crop precision and export speed

- Text-layer voter blocks are detected independently and sorted by Bengali/ASCII serial number.
- Crop geometry is tightened against page raster ink bounds; long cell-edge rules are excluded while retaining a one-pixel safety margin around glyphs. This keeps borders and adjacent voter content out without storing voter images.
- During PDF import, each text page is rasterized once for boundary analysis rather than rasterizing every voter separately.
- During export, each source page is rasterized once and reused for all voter crops on that page. Source pages render at up to 300 DPI with a 16-megapixel page cap; Bengali text artwork is cached and reused.
- Each voter image remains temporary in memory and is not saved as an individual file. The original voter PDF is saved once per unique SHA-256.
- Polling-centre, voter-area and ward labels are rendered as separate lines in the default slip layout; template mode supports the election-date field as well.

### Verified sample workload

Using the included 111-page / 1,860-voter PDF in the development container (6 slips per A4 page):

- Import and crop-boundary indexing: 5.66 seconds.
- PDF generation: 25.18 seconds for 1,860 slips / 310 pages.
- Output PDF: 28.11 MiB.

These are measured container results, not a Windows-PC performance guarantee. Re-run on the target PC for a final benchmark. The full 1,860-voter generation test and Python unit tests are included in the validation notes.

## v5.3.3 — Metadata correctness and focused import preview

- Fixed batch export so the effective polling-centre, voter-area and ward values are forwarded to the PDF renderer instead of being discarded.
- Added a saved-import metadata update action. The import form now loads the selected import's existing geography before edits, and changes are persisted to SQLite before export.
- Batch export continues to use each selected import's own saved metadata; single export uses the current single-list overrides.
- Removed the large full-page crop-grid preview from the Import screen. Only one borderless sample voter crop is rendered and shown.
- Kept source-PDF crop geometry and on-demand rendering; no per-voter image files are written by the crop preview.
- Added regression tests for batch metadata forwarding.

## Bengali PDF quality and settings update

- Bengali PDF rendering uses PyMuPDF `insert_htmlbox` and MuPDF HarfBuzz shaping, so Windows and Linux no longer depend on Pillow's optional Raqm build feature. Voter-centre, area, ward and election-date labels are rendered as complete strings and are never truncated to character limits.
- Noto Sans Bengali is bundled and embedded in generated PDFs; shaped visible text and an invisible Unicode text layer preserve correct appearance and searchable Bengali text.
- Voter source pages render at the selected 150/200/300 DPI quality, capped at 16 megapixels per page to keep memory bounded. Each page render is shared across its voter crops.
- Import uses one sample preview and no longer exposes the four crop-margin sliders or automatic-trim option.
- The voter-list table includes verified/unverified serial counts and duplicate-serial indicators; duplicate serials and duplicate candidate profiles are rejected.
- Settings save PDF quality and default page layout. Database backup/restore covers the SQLite data; source PDFs in the configured storage folder must be backed up separately.

## Dropdown metadata exactness

- Polling centre, voter area and ward fields use saved dropdown values in Import and single-PDF generation.
- PDF metadata is normalized as Unicode NFC and control-character trimmed before rendering.
- Election dates entered from the candidate date control are displayed as Bengali DD-MM-YYYY values (for example `২২-১২-২০২৬`) instead of raw ISO text.
- Template mode and the default slip layout both render the same centre, area, ward and election-date values.

## Import entry and performance

- District, upazila, union, ward, polling-centre and voter-area controls offer saved values as suggestions while allowing new text to be entered. A successful import persists new values for later use.
- Required import fields are checked in the UI before the engine call, so empty area/ward values do not produce a remote RPC error.
- The PDF quality settings provide 75, 100, 150, 200 and 300 DPI; 75 DPI is fastest, 200 DPI is the balanced default, and 300 DPI provides the highest detail. Crop sample previews use 200 DPI.
- The desktop UI uses keyboard-focus feedback, compact mobile navigation and responsive panels while retaining the existing dark theme.

## Cut & Stack print sorting

- Normal / Row-wise keeps serial order across the physical grid: 1, 2, 3, 4, 5, 6 on page 1.
- Cut & Stack / Bundle-wise creates cutting-machine-ready pages. For 6-up and 870 crops, page 1 is 1, 146, 291, 436, 581, 726; page 2 is 2, 147, 292, 437, 582, 727.
- The print mode is available in PDF generation and Settings and is forwarded to single and batch exports. Batch filenames include `CutStack` or `Normal` so output sets are identifiable.

## Exact metadata text boxes

- Centre, voter-area, ward and election-date values are rendered through auto-fitting MuPDF HTMLbox/HarfBuzz shaping inside their saved template boxes.
- Long values are scaled to fit rather than truncated or allowed to paint outside the configured percentage box.
- Default-slip metadata also has one dedicated line per field and ReportLab clipping boundaries, preventing overlap with neighbouring voter or header areas.
