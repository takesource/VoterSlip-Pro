# VoterSlip Pro v5.0 — Build Fix Notes

## Windows Actions failure fixed

The workflow failed in `actions/setup-node@v4` before dependencies were installed:

`Dependencies lock file is not found`

The workflow had `cache: npm`, which requires a lockfile in the repository. This source archive does not include `package-lock.json` and installs dependencies with `npm install`. The npm cache setting has therefore been removed. Node setup now proceeds without requiring a lockfile, and the existing `npm install --no-audit --no-fund` step installs the dependencies.

## Geographic integrity

- Each imported PDF is still identified by its SHA-256 content hash and the database enforces a unique hash.
- Imports remain associated with district, upazila, union, ward, polling center, voter area and gender.
- Slip generation now always reads ward, polling center and voter area from the selected import record. The UI no longer offers metadata overrides that could relabel one ward/center as another.
- Batch export continues to generate an individual PDF per selected import record, so different wards/unions are not merged into one import's voter crop stream.
- Candidate profiles remain separate from imported voter data, allowing the same imported voter crops to be used for multiple candidates.

## Validation performed in this environment

- Python source compilation: passed.
- Python unit tests: 4 passed.
- Full Windows installer build: not executed here. This environment is not Windows and does not have PyInstaller installed; GitHub Actions will install the pinned build dependencies and run the Windows packaging step.
