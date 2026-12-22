from pathlib import Path
import shutil
import sys

from PyInstaller.__main__ import run

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "python-engine"
OUT = ROOT / "resources" / "engine"
WORK = ROOT / "build" / "pyinstaller"
SPEC = ROOT / "build" / "spec"

OUT.mkdir(parents=True, exist_ok=True)
WORK.mkdir(parents=True, exist_ok=True)
SPEC.mkdir(parents=True, exist_ok=True)

args = [
    str(ENGINE / "run_engine.py"),
    "--name=voterslip_engine",
    "--onefile",
    "--clean",
    "--noconfirm",
    f"--paths={ENGINE}",
    f"--distpath={OUT}",
    f"--workpath={WORK}",
    f"--specpath={SPEC}",
    "--collect-all=fitz",
    "--collect-all=pymupdf",
    "--collect-all=reportlab",
    "--collect-all=PIL",
    "--hidden-import=fitz",
    "--hidden-import=reportlab.pdfbase._fontdata",
    f"--add-data={ENGINE / 'voterslip_engine' / 'fonts'}{';' if sys.platform == 'win32' else ':'}voterslip_engine/fonts",
]
run(args)
expected = OUT / ("voterslip_engine.exe" if sys.platform == "win32" else "voterslip_engine")
if not expected.is_file():
    raise SystemExit(f"PyInstaller output missing: {expected}")
print(f"Engine ready: {expected}")
