import os
import re
import json
import time
import tempfile
import unicodedata
import html
from functools import lru_cache
from PIL import Image
import fitz
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4, legal, letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from .db import get_conn
from .layout import compute_auto_grid
from .layout import compute_cut_stack_print_indices

PAGE_SIZES = {"A4": A4, "LEGAL": legal, "LETTER": letter}
MAX_RENDER_PIXELS = 16_000_000
DEFAULT_TEMPLATE_LAYOUT = {
    "voter": {"x": 0, "y": 64, "w": 68, "h": 32},
    "center": {"x": 1, "y": 49, "w": 66, "h": 7},
    "area": {"x": 1, "y": 57, "w": 42, "h": 6},
    "ward": {"x": 43, "y": 57, "w": 24, "h": 6},
    "date": {"x": 1, "y": 43, "w": 66, "h": 5},
}


def _normalize_pdf_text(value):
    """Normalize UTF-8 text and remove accidental surrounding/control characters."""
    text = unicodedata.normalize("NFC", str(value or "").strip())
    return "".join(ch for ch in text if ch not in "\r\n\t")


def _format_bangla_date(value):
    raw = _normalize_pdf_text(value)
    if not raw:
        return ""
    match = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", raw)
    if match:
        year, month, day = match.groups()
        raw = f"{day}-{month}-{year}"
    return raw.translate(str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯"))


def _normalize_template_layout(value):
    """Validate persisted percentage-based template positions before drawing."""
    try:
        supplied = json.loads(value) if isinstance(value, str) else value
    except (TypeError, ValueError):
        supplied = {}
    if not isinstance(supplied, dict):
        supplied = {}
    result = {}
    for key, default in DEFAULT_TEMPLATE_LAYOUT.items():
        item = supplied.get(key, {})
        if not isinstance(item, dict):
            item = {}
        box = {}
        for field in ("x", "y", "w", "h"):
            try:
                box[field] = float(item.get(field, default[field]))
            except (TypeError, ValueError):
                box[field] = float(default[field])
        box["w"] = max(1.0, min(100.0, box["w"]))
        box["h"] = max(1.0, min(100.0, box["h"]))
        box["x"] = max(0.0, min(100.0 - box["w"], box["x"]))
        box["y"] = max(0.0, min(100.0 - box["h"], box["y"]))
        result[key] = box
    return result

def _load_bangla_font():
    """Register the bundled Bengali font so the PDF always carries Noto Sans Bengali."""
    path = _load_bangla_font_path()
    if "BanglaFont" not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont("BanglaFont", path))
    return "BanglaFont"

def _load_bangla_font_path():
    module_dir = os.path.dirname(os.path.abspath(__file__))
    path = os.path.join(module_dir, "fonts", "NotoSansBengali-Regular.ttf")
    if os.path.isfile(path):
        return path
    raise RuntimeError("বাংলা ফন্ট পাওয়া যায়নি। অ্যাপের fonts ফোল্ডার পুনরায় ইনস্টল করুন।")

def _page_render_matrix(page_rect, quality_dpi: int = 200):
    dpi = int(quality_dpi)
    if dpi not in {75, 100, 150, 200, 300}:
        raise ValueError("PDF মান 75, 100, 150, 200 অথবা 300 DPI হতে হবে")
    target_scale = dpi / 72.0
    max_scale = (MAX_RENDER_PIXELS / max(1.0, page_rect.width * page_rect.height)) ** 0.5
    scale = min(target_scale, max_scale)
    return fitz.Matrix(scale, scale)


@lru_cache(maxsize=64)
def _bengali_image_reader(text: str, font_size: float, px_width: int,
                         px_height: int, align: str, wrap: bool):
    """Shape Bengali with MuPDF/HarfBuzz and cache the transparent artwork."""
    text = _normalize_pdf_text(text)
    if not text:
        return None
    font_path = _load_bangla_font_path()
    scale = 4
    point_width = max(1.0, px_width / scale)
    point_height = max(1.0, px_height / scale)
    start_size = max(3.0, min(float(font_size), point_height * 0.68))
    font_name = "NotoSansBengali"
    font_file = os.path.basename(font_path)
    white_space = "normal" if wrap else "nowrap"
    css = (
        f"@font-face {{ font-family: '{font_name}'; "
        f"src: url('{font_file}'); }}"
        f"body {{ font-family: '{font_name}'; font-size: {start_size:.3f}pt; "
        f"line-height: 1.2; color: #000; margin: 0; padding: 0; "
        f"text-align: {'left' if align == 'left' else 'center'}; "
        f"white-space: {white_space}; }}"
    )
    document = fitz.open()
    try:
        page = document.new_page(width=point_width, height=point_height)
        spare_height, _scale = page.insert_htmlbox(
            page.rect,
            f"<body>{html.escape(text)}</body>",
            css=css,
            archive=fitz.Archive(os.path.dirname(font_path)),
            scale_low=0,
        )
        if spare_height < 0:
            raise ValueError("টেমপ্লেটের Text Box-এ সম্পূর্ণ বাংলা লেখা ধরানো যাচ্ছে না")
        pix = page.get_pixmap(
            matrix=fitz.Matrix(scale, scale),
            alpha=True,
            annots=False,
        )
        image = Image.frombytes("RGBA", (pix.width, pix.height), pix.samples)
    finally:
        document.close()
    return ImageReader(image)


def _draw_bengali_image(c, x: float, y: float, width: float, height: float,
                        text: str, font_size: float, align: str = "left",
                        wrap: bool = False):
    """Draw cached MuPDF/HarfBuzz-shaped Bengali text in a PDF box."""
    if not text or width <= 0 or height <= 0:
        return
    scale = 4
    px_width = max(1, int(max(width, 1) * scale))
    px_height = max(1, int(max(height, 1) * scale))
    reader = _bengali_image_reader(str(text), float(font_size), px_width,
                                   px_height, align, bool(wrap))
    if reader is not None:
        c.saveState()
        try:
            path = c.beginPath()
            path.rect(x, y, width, height)
            c.clipPath(path, stroke=0, fill=0)
            c.drawImage(reader, x, y, width=width, height=height, preserveAspectRatio=True,
                        anchor='c', mask="auto")
        finally:
            c.restoreState()

def _draw_fitted_text(c, x: float, y: float, width: float, height: float,
                      text: str, max_font: float = 18.0, align: str = "left",
                      wrap: bool = True):
    if width <= 0 or height <= 0:
        return
    font_size = max(3.0, min(float(max_font), height * 0.68))
    _draw_bengali_image(c, x, y, width, height, text, font_size, align, wrap=wrap)

def _draw_text(c, x: float, y: float, text: str):
    size = float(getattr(c, "_fontSize", 10.0) or 10.0)
    _draw_bengali_image(c, x, y - size * 0.12, max(size * 28, 40), max(size * 1.5, 12),
                        text, size, "left", wrap=False)


def _draw_hidden_unicode_text(c, x: float, y: float, font_name: str, values):
    """Keep actual Unicode text searchable while the shaped raster remains visible."""
    lines = [_normalize_pdf_text(value) for value in values if _normalize_pdf_text(value)]
    if not lines:
        return
    text = c.beginText(x, y)
    text.setFont(font_name, 1)
    text.setTextRenderMode(3)
    for line in lines:
        text.textLine(line)
    c.drawText(text)


def _safe_filename(name: str) -> str:
    return (re.sub(r'[\\/*?:"<>|]+', '_', str(name or '')).strip(' .')[:80] or 'unnamed')

def generate_slips_pdf(
    import_id: int,
    candidate_id: int,
    output_path: str,
    per_page: int = 4,
    page_size_name: str = "A4",
    polling_center: str | None = None,
    voter_area_override: str | None = None,
    ward_override: str | None = None,
    margin_mm: float = 5.0,
    gap_mm: float = 2.0,
    orientation: str = "auto",
    quality_dpi: int = 200,
    print_mode: str = "normal",
):
    t0 = time.perf_counter()
    per_page = int(per_page)
    if per_page not in {1, 2, 4, 6, 8, 10}:
        raise ValueError("প্রতি পৃষ্ঠায় স্লিপ ১, ২, ৪, ৬, ৮ অথবা ১০ হতে হবে")
    print_mode = str(print_mode or "normal").strip().lower().replace("-", "_")
    if print_mode not in {"normal", "cut_stack"}:
        raise ValueError("Print mode Normal অথবা Cut & Stack হতে হবে")
    with get_conn() as conn:
        imp = conn.execute("SELECT * FROM imports WHERE id = ?", (import_id,)).fetchone()
        if not imp:
            raise ValueError("ইম্পোর্ট রেকর্ড পাওয়া যায়নি")
        cand = conn.execute("SELECT * FROM candidates WHERE id = ?", (candidate_id,)).fetchone()
        if not cand:
            raise ValueError("প্রার্থী পাওয়া যায়নি")
        total_crops = conn.execute(
            "SELECT COUNT(*) FROM voter_crops WHERE import_id = ?", (import_id,)
        ).fetchone()[0]
        if not total_crops:
            raise ValueError("এই ইম্পোর্টে কোনো ভোটার ক্রপ পাওয়া যায়নি")
        # Keep the SQLite cursor streaming; do not load 50,000 image paths at once.
        crop_columns = {r[1] for r in conn.execute("PRAGMA table_info(voter_crops)").fetchall()}
        metadata_mode = {"page_num", "crop_geometry"}.issubset(crop_columns)
        if metadata_mode:
            crops_query = conn.execute(
                "SELECT page_num, crop_geometry, image_path, original_serial "
                "FROM voter_crops WHERE import_id = ? ORDER BY slot_index ASC",
                (import_id,)
            )
            if print_mode == "cut_stack":
                crops_rows = crops_query.fetchall()
                crop_order = compute_cut_stack_print_indices(total_crops, per_page)
                crops_cursor = [crops_rows[index] for index in crop_order]
            else:
                crops_cursor = crops_query
            source_path = str(imp["source_path"] or "")
            if not source_path or not os.path.isfile(source_path):
                raise FileNotFoundError("মূল ভোটার PDF পাওয়া যায়নি")
            source_doc = fitz.open(source_path)
        else:  # Backward compatibility for older databases and migration tests.
            crops_query = conn.execute(
                "SELECT image_path FROM voter_crops WHERE import_id = ? ORDER BY slot_index ASC", (import_id,)
            )
            if print_mode == "cut_stack":
                crops_rows = crops_query.fetchall()
                crop_order = compute_cut_stack_print_indices(total_crops, per_page)
                crops_cursor = [crops_rows[index] for index in crop_order]
            else:
                crops_cursor = crops_query
            source_doc = None

        page_key = str(page_size_name or "A4").upper()
        if page_key not in PAGE_SIZES:
            raise ValueError(f"অসমর্থিত পেজ সাইজ: {page_size_name}")
        page_w, page_h = PAGE_SIZES[page_key]
        template_path = str(cand["template_path"] or "").strip() if "template_path" in cand.keys() else ""
        template_layout = _normalize_template_layout(
            cand["template_layout"] if "template_layout" in cand.keys() else "{}"
        )
        if template_path and not os.path.isfile(template_path):
            raise FileNotFoundError(f"স্লিপ টেমপ্লেট ফাইল পাওয়া যায়নি: {template_path}")
        template_reader = ImageReader(template_path) if template_path else None
        template_aspect = None
        if template_reader:
            template_width, template_height = template_reader.getSize()
            template_aspect = template_width / template_height
        orientation = str(orientation or "auto").lower()
        if orientation == "portrait":
            if page_w > page_h:
                page_w, page_h = page_h, page_w
            template_aspect = None
        elif orientation == "landscape":
            if page_w < page_h:
                page_w, page_h = page_h, page_w
        elif template_reader and template_aspect and template_aspect > 1 and page_w < page_h:
            page_w, page_h = page_h, page_w
        margin_pt = max(0.0, min(25.0, float(margin_mm))) * 72.0 / 25.4
        gap_pt = max(0.0, min(15.0, float(gap_mm))) * 72.0 / 25.4
        grid = compute_auto_grid(
            page_w, page_h, per_page, margin=margin_pt, gap=gap_pt,
            preferred_aspect=template_aspect
        )
        font_name = _load_bangla_font()

        photo_path = str(cand["photo_path"] or "").strip()
        symbol_path = str(cand["symbol_path"] or "").strip()
        if photo_path and not os.path.isfile(photo_path):
            raise FileNotFoundError(f"প্রার্থীর ছবির ফাইল পাওয়া যায়নি: {photo_path}")
        if symbol_path and not os.path.isfile(symbol_path):
            raise FileNotFoundError(f"প্রতীকের ছবির ফাইল পাওয়া যায়নি: {symbol_path}")
        photo_reader = ImageReader(photo_path) if photo_path else None
        symbol_reader = ImageReader(symbol_path) if symbol_path else None

        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        # Write to a temporary file first so an interrupted job cannot leave a
        # seemingly-complete PDF at the final destination.
        fd, temp_path = tempfile.mkstemp(prefix=".voterslip-", suffix=".tmp.pdf", dir=os.path.dirname(os.path.abspath(output_path)))
        os.close(fd)
        try:
            c = canvas.Canvas(temp_path, pagesize=(page_w, page_h), pageCompression=1)
            c.setTitle(f"VoterSlips - {cand['name']}")
    
            # None means use the saved list value; an explicit string (including
            # an empty string) is the current UI override and must win.
            ward_text = _normalize_pdf_text(imp["ward"] if ward_override is None else ward_override)
            area_text = _normalize_pdf_text(imp["voter_area"] if voter_area_override is None else voter_area_override)
            center_text = _normalize_pdf_text((imp["polling_center"] or "") if polling_center is None else polling_center)
            election_date_text = _format_bangla_date(
                cand["election_date"] if "election_date" in cand.keys() else ""
            )
            quality_dpi = int(quality_dpi)
            if quality_dpi not in {75, 100, 150, 200, 300}:
                raise ValueError("PDF মান 75, 100, 150, 200 অথবা 300 DPI হতে হবে")
            cached_page_no = None
            cached_page_image = None
            for idx, row in enumerate(crops_cursor):
                voter_serial = str(row["original_serial"] or "") if metadata_mode else ""
                if metadata_mode:
                    geometry = json.loads(row["crop_geometry"] or "{}")
                    page_no = int(row["page_num"]) - 1
                    if page_no < 0 or page_no >= len(source_doc):
                        raise ValueError(f"মূল PDF পৃষ্ঠা পাওয়া যায়নি: {row['page_num']}")
                    source_page = source_doc[page_no]
                    page_rect = source_page.rect
                    # Render each source page once, then crop all voters on that page
                    # from the in-memory raster. This avoids 1,860 separate MuPDF
                    # renders and JPEG encodes for a typical 1,860-voter PDF.
                    if cached_page_no != page_no:
                        if cached_page_image is not None:
                            cached_page_image.close()
                        page_pix = source_page.get_pixmap(
                            matrix=_page_render_matrix(page_rect, quality_dpi),
                            alpha=False, annots=False
                        )
                        cached_page_image = Image.frombytes(
                            "RGB", (page_pix.width, page_pix.height), page_pix.samples
                        )
                        cached_page_no = page_no
                        del page_pix
                    page_image = cached_page_image
                    px0 = max(0, int(round(page_image.width * float(geometry.get("x", 0)))))
                    py0 = max(0, int(round(page_image.height * float(geometry.get("y", 0)))))
                    px1 = min(page_image.width, int(round(page_image.width * (float(geometry.get("x", 0)) + float(geometry.get("w", 1))))))
                    py1 = min(page_image.height, int(round(page_image.height * (float(geometry.get("y", 0)) + float(geometry.get("h", 1))))))
                    if px1 <= px0 or py1 <= py0:
                        raise ValueError(f"ভোটার {idx + 1}-এর ক্রপ সীমানা ভুল")
                    voter_image = page_image.crop((px0, py0, px1, py1))
                    voter_reader = ImageReader(voter_image)
                else:
                    voter_reader = row["image_path"]
                slot = idx % per_page
                if idx > 0 and slot == 0:
                    c.showPage()
    
                col = slot % grid.cols
                r = slot // grid.cols
                x = grid.margin_x + col * (grid.cell_w + grid.gap_x)
                y = page_h - grid.margin_y - (r + 1) * grid.cell_h - r * grid.gap_y
                w = grid.cell_w
                h = grid.cell_h
    
                if template_reader:
                    c.drawImage(template_reader, x, y, width=w, height=h, mask='auto')
                    boxes = {}
                    for key, pct in template_layout.items():
                        boxes[key] = (
                            x + w * pct["x"] / 100,
                            y + h * (100 - pct["y"] - pct["h"]) / 100,
                            w * pct["w"] / 100,
                            h * pct["h"] / 100,
                        )
                    voter_x, voter_y, voter_w, voter_h = boxes["voter"]
                    c.drawImage(voter_reader, voter_x, voter_y, width=voter_w, height=voter_h,
                                preserveAspectRatio=True, anchor='c', mask='auto')
                    c.setFillColorRGB(0, 0, 0)
                    for key, label, value in (
                        ("center", "ভোট কেন্দ্র:", center_text),
                        ("area", "ভোটার এলাকা:", area_text),
                        ("ward", "ওয়ার্ড নং:", ward_text),
                        ("date", "ভোট গ্রহণের তারিখ:", election_date_text),
                    ):
                        text_x, text_y, text_w, text_h = boxes[key]
                        combined = f"{label} {str(value or '')}".strip()
                        _draw_fitted_text(
                            c, text_x, text_y, text_w, text_h,
                            combined, max_font=18.0, align="left", wrap=False
                        )
                    _draw_hidden_unicode_text(c, x + 2, y + 2, font_name, (
                        voter_serial, cand["name"], cand["position"], cand["symbol_name"],
                        f"ভোট কেন্দ্র: {center_text}",
                        f"ভোটার এলাকা: {area_text}",
                        f"ওয়ার্ড নং: {ward_text}",
                        f"ভোট গ্রহণের তারিখ: {election_date_text}" if election_date_text else "",
                    ))
                    continue

                c.setLineWidth(0.75)
                c.setStrokeColorRGB(0.18, 0.2, 0.24)
                c.rect(x, y, w, h)
    
                header_h = h * 0.34
                header_y = y + h - header_h
                c.setFillColorRGB(0.95, 0.96, 0.98)
                c.rect(x, header_y, w, header_h, fill=1, stroke=0)
    
                if photo_reader:
                    pw = w * 0.22
                    ph = header_h * 0.88
                    c.drawImage(photo_reader, x + 4, header_y + (header_h - ph) / 2, width=pw, height=ph, preserveAspectRatio=True, mask='auto')
    
                left_col_w = w * 0.24
                if symbol_reader:
                    sw = left_col_w * 0.85
                    sh = (h - header_h) * 0.72
                    c.drawImage(symbol_reader, x + 4, y + 6, width=sw, height=sh, preserveAspectRatio=True, mask='auto')
    
                tx = x + w * 0.26
                c.setFillColorRGB(0.05, 0.05, 0.05)
                c.setFont(font_name, max(6, min(11, h * 0.06)))
                if cand["slogan_top"]:
                    _draw_text(c, tx, header_y + header_h * 0.76, cand["slogan_top"])
                c.setFont(font_name, max(7, min(14, h * 0.085)))
                _draw_text(c, tx, header_y + header_h * 0.44, cand["name"])
                c.setFont(font_name, max(6, min(10, h * 0.055)))
                sub = f"{cand['position']}  |  {cand['symbol_name']}".strip(" |")
                _draw_text(c, tx, header_y + header_h * 0.16, sub)
    
                strip_h = max(36.0, min(h * 0.25, 72.0))
                strip_y = header_y - strip_h
                c.setLineWidth(0.4)
                c.line(x + left_col_w, strip_y, x + w, strip_y)
                c.setFillColorRGB(0.1, 0.1, 0.1)
                metadata = (
                    f"ভোট কেন্দ্র: {center_text}",
                    f"ভোটার এলাকা: {area_text}",
                    f"ওয়ার্ড নং: {ward_text}",
                    f"ভোট গ্রহণের তারিখ: {election_date_text}",
                )
                metadata_line_h = strip_h / len(metadata)
                metadata_font = max(5.5, min(9.5, h * 0.048))
                for line_no, value in enumerate(metadata):
                    _draw_fitted_text(
                        c, x + left_col_w + 4,
                        strip_y + strip_h - (line_no + 1) * metadata_line_h,
                        w - left_col_w - 8, metadata_line_h,
                        value, max_font=metadata_font, align="left", wrap=False,
                    )
    
                crop_x = x + left_col_w + 3
                crop_y = y + 4
                crop_w = w - left_col_w - 6
                crop_h = strip_y - y - 6
                c.drawImage(voter_reader, crop_x, crop_y, width=crop_w, height=crop_h, preserveAspectRatio=True, anchor='c')
    
                c.setLineWidth(0.4)
                c.line(x + left_col_w, y, x + left_col_w, header_y)
                _draw_hidden_unicode_text(c, x + 2, y + 2, font_name, (
                    voter_serial, cand["name"], cand["position"], cand["symbol_name"],
                    f"ভোট কেন্দ্র: {center_text}",
                    f"ভোটার এলাকা: {area_text}",
                    f"ওয়ার্ড নং: {ward_text}",
                    f"ভোট গ্রহণের তারিখ: {election_date_text}" if election_date_text else "",
                ))
    
            c.save()
            os.replace(temp_path, output_path)
        except Exception:
            try:
                os.remove(temp_path)
            except OSError:
                pass
            raise
        finally:
            if cached_page_image is not None:
                cached_page_image.close()
            if source_doc is not None:
                source_doc.close()
        elapsed = round(time.perf_counter() - t0, 2)
        return {
            "output_path": output_path,
            "total_slips": total_crops,
            "total_pages": (total_crops + per_page - 1) // per_page,
            "per_page": per_page,
            "elapsed_sec": elapsed
        }

def generate_batch_pdfs(
    import_ids: list,
    candidate_id: int,
    output_dir: str,
    per_page: int = 4,
    page_size_name: str = "A4",
    polling_center_override: str | None = None,
    voter_area_override: str | None = None,
    ward_override: str | None = None,
    margin_mm: float = 5.0,
    gap_mm: float = 2.0,
    orientation: str = "auto",
    quality_dpi: int = 200,
    print_mode: str = "normal",
):
    t0 = time.perf_counter()
    per_page = int(per_page)
    if per_page not in {1, 2, 4, 6, 8, 10}:
        raise ValueError("প্রতি পৃষ্ঠায় স্লিপ ১, ২, ৪, ৬, ৮ অথবা ১০ হতে হবে")
    print_mode = str(print_mode or "normal").strip().lower().replace("-", "_")
    if print_mode not in {"normal", "cut_stack"}:
        raise ValueError("Print mode Normal অথবা Cut & Stack হতে হবে")
    import_ids = list(dict.fromkeys(int(value) for value in import_ids))
    results = []
    jobs = []
    failed = []
    if not import_ids:
        raise ValueError("ব্যাচ এক্সপোর্টের জন্য অন্তত একটি তালিকা নির্বাচন করুন")
    os.makedirs(output_dir, exist_ok=True)
    with get_conn() as conn:
        cand = conn.execute("SELECT name FROM candidates WHERE id = ?", (candidate_id,)).fetchone()
        cand_slug = _safe_filename(cand["name"] if cand else "Candidate")
        for imp_id in import_ids:
            imp = conn.execute("SELECT * FROM imports WHERE id = ?", (int(imp_id),)).fetchone()
            if not imp:
                failed.append({"import_id": imp_id, "error": "ইম্পোর্ট রেকর্ড পাওয়া যায়নি"})
                continue
            gender_bn = "Male" if imp["gender"] == "male" else "Female"
            center_part = f"_{_safe_filename(imp['polling_center'])}" if imp["polling_center"] else ""
            mode_label = "CutStack" if print_mode == "cut_stack" else "Normal"
            fname = f"{cand_slug}_{_safe_filename(imp['district'])}_{_safe_filename(imp['upazila'])}_{_safe_filename(imp['union_name'])}_W{_safe_filename(imp['ward'])}{center_part}_{_safe_filename(imp['voter_area'])}_{gender_bn}_I{imp_id}_{per_page}up_{mode_label}.pdf"
            out_path = os.path.join(output_dir, fname)
            effective_center = (imp["polling_center"] or "") if polling_center_override is None else polling_center_override
            jobs.append((int(imp_id), out_path, effective_center))

    for imp_id, out_path, center_val in jobs:
        try:
            res = generate_slips_pdf(
                import_id=imp_id,
                candidate_id=candidate_id,
                output_path=out_path,
                per_page=per_page,
                page_size_name=page_size_name,
                polling_center=center_val,
                voter_area_override=voter_area_override,
                ward_override=ward_override,
                margin_mm=margin_mm,
                gap_mm=gap_mm,
                orientation=orientation,
                quality_dpi=quality_dpi,
                print_mode=print_mode,
            )
            results.append(res)
        except Exception as exc:
            failed.append({"import_id": imp_id, "error": str(exc)})

    return {
        "files_generated": len(results),
        "total_slips": sum(r["total_slips"] for r in results),
        "output_dir": output_dir,
        "failed": failed,
        "elapsed_sec": round(time.perf_counter() - t0, 2)
    }
