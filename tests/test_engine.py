import os
import sqlite3
import unittest
import sys
from pathlib import Path
from unittest.mock import patch

import fitz
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python-engine"))
from voterslip_engine.generate import (
    _page_render_matrix,
    _bengali_image_reader,
    _format_bangla_date,
    _normalize_pdf_text,
    _load_bangla_font_path,
    _normalize_template_layout,
    _safe_filename,
    generate_slips_pdf, generate_batch_pdfs,
)
from voterslip_engine.importer import _save_borderless_voter_crop, _ink_bounds_on_page, _text_voter_blocks, _serial_sort_value, preview_voter_pdf, preview_crop_samples, import_voter_pdf
from voterslip_engine.layout import compute_auto_grid, compute_cut_stack_print_indices
from voterslip_engine import db
import tempfile

class EngineValidationTests(unittest.TestCase):
    def test_cut_stack_6up_stacks_into_sequential_bundles(self):
        order = compute_cut_stack_print_indices(870, 6)
        page_one = [index + 1 for index in order[:6]]
        page_two = [index + 1 for index in order[6:12]]
        self.assertEqual(page_one, [1, 146, 291, 436, 581, 726])
        self.assertEqual(page_two, [2, 147, 292, 437, 582, 727])
        first_bundle = [index + 1 for index in range(0, 870, 145)]
        self.assertEqual(first_bundle[:6], [1, 146, 291, 436, 581, 726])
    def test_dropdown_metadata_is_normalized_and_date_is_bengali(self):
        self.assertEqual(
            _normalize_pdf_text("  চর বগা সরকারি প্রাথমিক বিদ্যালয়\t"),
            "চর বগা সরকারি প্রাথমিক বিদ্যালয়",
        )
        self.assertEqual(_normalize_pdf_text("ওয়ার্ড-৭"), "ওয়ার্ড-৭")
        self.assertEqual(_format_bangla_date("2026-12-22"), "২২-১২-২০২৬")

    def test_safe_filename_removes_windows_reserved_characters(self):
        self.assertEqual(_safe_filename('A/B:C*D?'), 'A_B_C_D_')

    def test_custom_grid_margin_and_gap_are_applied(self):
        grid = compute_auto_grid(595.27, 841.89, 4, margin=28.35, gap=14.17)
        self.assertAlmostEqual(grid.margin_x, 28.35)
        self.assertAlmostEqual(grid.gap_y, 14.17)
        self.assertGreater(grid.cell_w, 0)
        self.assertGreater(grid.cell_h, 0)

    def test_safe_filename_has_fallback(self):
        self.assertEqual(_safe_filename(' . '), 'unnamed')

    def test_generate_rejects_unsupported_per_page_before_database_access(self):
        with self.assertRaises(ValueError):
            generate_slips_pdf(1, 1, 'unused.pdf', per_page=3)

    def test_borderless_crop_removes_blank_and_cell_border(self):
        with tempfile.TemporaryDirectory() as d:
            im = Image.new("RGB", (120, 80), "white")
            draw = ImageDraw.Draw(im)
            draw.rectangle((1, 1, 118, 78), outline="black", width=1)
            draw.rectangle((22, 18, 95, 60), fill="black")
            class Pix:
                width, height = im.size
                samples = im.tobytes()
            out = os.path.join(d, "crop.jpg")
            _save_borderless_voter_crop(Pix(), __import__('pathlib').Path(out))
            with Image.open(out) as crop:
                self.assertLess(crop.width, 100)
                self.assertLess(crop.height, 65)
                self.assertGreater(crop.width, 65)

    def test_borderless_crop_removes_cell_border_and_blank_margin(self):
        with tempfile.TemporaryDirectory() as d:
            im = Image.new("RGB", (120, 80), "white")
            draw = ImageDraw.Draw(im)
            draw.rectangle((1, 1, 118, 78), outline="black", width=1)
            draw.rectangle((22, 18, 95, 60), fill="black")
            class Pix:
                width, height = im.size
                samples = im.tobytes()
            out = os.path.join(d, "voter.jpg")
            _save_borderless_voter_crop(Pix(), __import__("pathlib").Path(out))
            with Image.open(out) as crop:
                self.assertLess(crop.width, 100)
                self.assertLess(crop.height, 60)
                self.assertGreater(crop.width, 65)

    def test_ink_bounds_remove_cell_rules_without_cutting_text(self):
        image = Image.new("RGB", (400, 160), "white")
        draw = ImageDraw.Draw(image)
        draw.line((0, 0, 399, 0), fill="black", width=3)
        draw.line((0, 0, 0, 159), fill="black", width=3)
        draw.text((24, 24), "Voter Name 12345", fill="black")
        from fitz import Rect
        clean = _ink_bounds_on_page(image, Rect(0, 0, 200, 80), 2.0, 2.0)
        self.assertGreater(clean.x0, 0.5)
        self.assertGreater(clean.y0, 0.5)
        self.assertGreater(clean.width, 30)
        self.assertGreater(clean.height, 3)

    def test_grid_is_positive_for_supported_page_counts(self):
        for count in (1, 2, 4, 6, 8, 10):
            grid = compute_auto_grid(595.27, 841.89, count)
            self.assertGreater(grid.cell_w, 0)
            self.assertGreater(grid.cell_h, 0)

    def test_one_slip_grid_uses_full_page_content_area(self):
        grid = compute_auto_grid(595.27, 841.89, 1, margin=28.35, gap=14.17)
        self.assertEqual((grid.cols, grid.rows), (1, 1))
        self.assertEqual(grid.margin_x, 28.35)
        self.assertGreater(grid.cell_w, 500)
        self.assertGreater(grid.cell_h, 700)

    def test_bengali_font_and_conjunct_strings_are_available(self):
        font_path = _load_bangla_font_path()
        self.assertTrue(os.path.isfile(font_path))
        conjuncts = ("দল", "পল্লী", "বুদ্ধি", "ত্রিবেণী", "কৃষ্ণ", "জ্ঞান",
                     "শ্রেণী", "স্থিত", "আইন", "হাসনাইন", "ড়", "্য", "ন্ন", "ক্ক",
                     "০১", "১২৩")
        for text in conjuncts:
            self.assertTrue(text)
            reader = _bengali_image_reader(text, 12, 400, 80, "left", True)
            self.assertIsNotNone(reader)

    def test_bengali_rendering_does_not_depend_on_pillow_raqm_feature(self):
        reader = _bengali_image_reader("দল পল্লী বুদ্ধি", 12, 400, 80, "left", True)
        self.assertIsNotNone(reader)

    def test_bengali_metadata_box_auto_fits_long_values(self):
        for value in (
            "ভোট কেন্দ্র: চরবগা সরকারি প্রাথমিক বিদ্যালয় ও উচ্চ মাধ্যমিক পরীক্ষাকেন্দ্র",
            "ভোটার এলাকা: পূর্ব চরবগা গ্রাম, পশ্চিম চরবগা বাজার, উত্তর পাড়া",
            "ওয়ার্ড নং: ৭",
            "ভোট গ্রহণের তারিখ: ২২-১২-২০২৬",
        ):
            reader = _bengali_image_reader(value, 18, 320, 48, "left", False)
            self.assertIsNotNone(reader)
            self.assertEqual(reader.getSize(), (320, 48))

    def test_bengali_artwork_uses_harfbuzz_html_shaping_not_plain_textbox(self):
        phrase = "ভোট কেন্দ্র: চরবগা সরকারি প্রাথমিক বিদ্যালয়"
        reader = _bengali_image_reader(phrase, 24, 1400, 100, "left", False)
        actual = Image.frombytes("RGB", reader.getSize(), reader.getRGBData())
        font_path = _load_bangla_font_path()
        css = (
            "@font-face { font-family: 'NotoSansBengali'; "
            "src: url('NotoSansBengali-Regular.ttf'); }"
            "body { font-family: 'NotoSansBengali'; font-size: 17.000pt; "
            "line-height: 1.2; color: #000; margin: 0; padding: 0; "
            "text-align: left; white-space: nowrap; }"
        )
        reference_document = fitz.open()
        reference_page = reference_document.new_page(width=350, height=25)
        reference_page.insert_htmlbox(
            reference_page.rect, f"<body>{phrase}</body>", css=css,
            archive=fitz.Archive(os.path.dirname(font_path)), scale_low=0.25,
        )
        reference = Image.frombytes(
            "RGBA", (1400, 100),
            reference_page.get_pixmap(matrix=fitz.Matrix(4, 4), alpha=True).samples,
        ).convert("RGB")
        reference_document.close()
        document = fitz.open()
        page = document.new_page(width=350, height=25)
        page.insert_font(fontname="BanglaMuPDF", fontfile=font_path)
        page.insert_textbox(
            page.rect, phrase, fontsize=17, fontname="BanglaMuPDF", color=(0, 0, 0)
        )
        plain_text = Image.frombytes(
            "RGB", (1400, 100),
            document[0].get_pixmap(matrix=fitz.Matrix(4, 4), alpha=False).samples,
        )
        document.close()
        self.assertEqual(actual.tobytes(), reference.tobytes())
        self.assertNotEqual(actual.tobytes(), plain_text.tobytes())

    def test_pdf_source_page_render_uses_high_quality_with_a_memory_cap(self):
        from fitz import Rect
        normal = _page_render_matrix(Rect(0, 0, 595.27, 841.89), 300)
        self.assertAlmostEqual(normal.a, 300 / 72, places=5)
        fast = _page_render_matrix(Rect(0, 0, 595.27, 841.89), 75)
        self.assertAlmostEqual(fast.a, 75 / 72, places=5)
        balanced = _page_render_matrix(Rect(0, 0, 595.27, 841.89), 200)
        self.assertAlmostEqual(balanced.a, 200 / 72, places=5)
        huge = _page_render_matrix(Rect(0, 0, 10000, 10000), 300)
        self.assertLess(huge.a, normal.a)
        self.assertLessEqual((10000 * huge.a) ** 2, 16_000_000)

    def test_template_layout_clamps_boxes_inside_slip(self):
        layout = _normalize_template_layout({
            "voter": {"x": 95, "y": -10, "w": 20, "h": 30},
            "center": {"x": "invalid", "w": 0}
        })
        self.assertEqual(layout["voter"], {"x": 80.0, "y": 0.0, "w": 20.0, "h": 30.0})
        self.assertEqual(layout["center"]["x"], 1.0)
        self.assertEqual(layout["center"]["w"], 1.0)

    def test_bengali_serials_sort_numerically(self):
        self.assertEqual(_serial_sort_value("১৭১৭"), 1717)
        self.assertEqual(_serial_sort_value("0009"), 9)
        self.assertEqual(_serial_sort_value("০০০১"), 1)
        self.assertIsNone(_serial_sort_value(""))

    def test_text_voter_block_detection_uses_complete_record_bounds(self):
        with tempfile.TemporaryDirectory() as directory:
            pdf_path = os.path.join(directory, "text-blocks.pdf")
            document = fitz.open()
            page = document.new_page(width=842, height=595)
            font_path = str(Path(__file__).resolve().parents[1] / "python-engine/voterslip_engine/fonts/NotoSansBengali-Regular.ttf")
            page.insert_font(fontname="bangla", fontfile=font_path)
            page.insert_textbox(
                fitz.Rect(50, 35, 330, 160),
                "১৭১৭. নাম: পরীক্ষামূলক ভোটার\nভোটার নং: ৫১০৪০৬০০০৯৮৪\nপিতা: পরীক্ষক\nমাতা: পরীক্ষিকা\nপেশা: পরীক্ষার্থী\nঠিকানা: পরীক্ষামূলক ঠিকানা",
                fontname="bangla", fontsize=11,
            )
            document.save(pdf_path)
            document.close()
            with fitz.open(pdf_path) as source:
                blocks = _text_voter_blocks(source[0])
            self.assertEqual(len(blocks), 1)
            rect, serial = blocks[0]
            self.assertEqual(serial, "১৭১৭")
            self.assertGreater(rect.width, 100)
            self.assertGreater(rect.height, 50)
            samples = preview_crop_samples(pdf_path, skip_first_page=False, sample_count=3)
            self.assertEqual(samples["sample_count"], 1)
            self.assertEqual(samples["samples"][0]["serial"], "১৭১৭")
            self.assertTrue(samples["samples"][0]["data_url"].startswith("data:image/png;base64,"))

    def test_import_stores_text_layer_crops_in_serial_order(self):
        with tempfile.TemporaryDirectory() as directory:
            pdf_path = os.path.join(directory, "serial-order.pdf")
            document = fitz.open()
            page = document.new_page(width=842, height=595)
            font_path = str(Path(__file__).resolve().parents[1] / "python-engine/voterslip_engine/fonts/NotoSansBengali-Regular.ttf")
            page.insert_font(fontname="bangla", fontfile=font_path)
            records = [
                ("০০০২", fitz.Rect(330, 40, 600, 170)),
                ("০০০১", fitz.Rect(50, 40, 320, 170)),
            ]
            for serial, box in records:
                page.insert_textbox(
                    box,
                    f"{serial}. নাম: পরীক্ষামূলক ভোটার\nভোটার নং: ৫১০৪০৬০০০৯৮৪\nপিতা: পরীক্ষক\nমাতা: পরীক্ষিকা\nপেশা: পরীক্ষার্থী\nঠিকানা: পরীক্ষামূলক ঠিকানা",
                    fontname="bangla", fontsize=11,
                )
            document.save(pdf_path)
            document.close()
            db_path = os.path.join(directory, "test.db")
            storage_root = os.path.join(directory, "storage")
            with patch.object(db, "APP_DIR", directory), patch.object(db, "DB_PATH", db_path), \
                    patch.object(db, "CROPS_DIR", os.path.join(directory, "crops")):
                db.init_db()
                db.set_setting("storage_root", storage_root)
                result = import_voter_pdf(
                    pdf_path, "জেলা", "উপজেলা", "ইউনিয়ন", "১", "কেন্দ্র", "এলাকা", "male",
                    skip_first_page=False, dpi=300,
                )
                conn = db.get_conn()
                try:
                    rows = conn.execute(
                        "SELECT original_serial, slot_index FROM voter_crops WHERE import_id=? ORDER BY slot_index",
                        (result["import_id"],)
                    ).fetchall()
                finally:
                    conn.close()
            self.assertEqual([row["original_serial"] for row in rows], ["০০০১", "০০০২"])
            self.assertEqual([row["slot_index"] for row in rows], [1, 2])
            preview = preview_crop_samples(pdf_path, skip_first_page=False)
            self.assertEqual(preview["sample_count"], 1)

    def test_pdf_preview_returns_image_and_grid_cells(self):
        with tempfile.TemporaryDirectory() as directory:
            pdf_path = os.path.join(directory, "preview.pdf")
            document = fitz.open()
            page = document.new_page(width=842, height=595)
            page.insert_text((50, 50), "0001. Name:")
            document.save(pdf_path)
            document.close()
            preview = preview_voter_pdf(pdf_path, skip_first_page=False, dpi=100)
            self.assertTrue(preview["data_url"].startswith("data:image/jpeg;base64,"))
            self.assertGreater(preview["width"], 0)
            self.assertGreater(preview["height"], 0)
            self.assertGreater(len(preview["cells"]), 0)

    def test_auto_grid_prefers_uploaded_template_aspect(self):
        grid = compute_auto_grid(841.89, 595.27, 4, preferred_aspect=1.5)
        self.assertEqual((grid.cols, grid.rows), (2, 2))
        self.assertAlmostEqual(grid.cell_w / grid.cell_h, 1.5, delta=0.1)

    def test_template_generation_uses_landscape_page_and_overlays(self):
        with tempfile.TemporaryDirectory() as directory:
            template_path = os.path.join(directory, "template.png")
            crop_path = os.path.join(directory, "voter.png")
            output_path = os.path.join(directory, "slips.pdf")
            Image.new("RGB", (600, 400), "white").save(template_path)
            Image.new("RGB", (300, 120), "black").save(crop_path)
            conn = sqlite3.connect(":memory:")
            conn.row_factory = sqlite3.Row
            conn.executescript("""
                CREATE TABLE imports (id INTEGER, ward TEXT, voter_area TEXT, polling_center TEXT);
                CREATE TABLE candidates (
                    id INTEGER, name TEXT, photo_path TEXT, symbol_path TEXT, slogan_top TEXT,
                    position TEXT, symbol_name TEXT, template_path TEXT, template_layout TEXT,
                    election_date TEXT
                );
                CREATE TABLE voter_crops (import_id INTEGER, slot_index INTEGER, image_path TEXT);
            """)
            conn.execute("INSERT INTO imports VALUES (1, '২', 'চর বগা', 'উত্তর কেন্দ্র')")
            conn.execute(
                "INSERT INTO candidates VALUES (1, 'প্রার্থী', '', '', '', '', '', ?, '{}', '2026-12-22')",
                (template_path,)
            )
            conn.execute("INSERT INTO voter_crops VALUES (1, 1, ?)", (crop_path,))
            conn.execute(
                "INSERT INTO candidates VALUES (2, 'দ্বিতীয় প্রার্থী', '', '', '', '', '', ?, '{}', '2026-12-22')",
                (template_path,)
            )
            with patch("voterslip_engine.generate.get_conn", return_value=conn):
                long_center = "চরবগা সরকারি প্রাথমিক বিদ্যালয় ও পরীক্ষাকেন্দ্র"
                long_area = "পূর্ব চরবগা গ্রাম পশ্চিম পাড়া"
                result = generate_slips_pdf(
                    1, 1, output_path, orientation="landscape",
                    polling_center=long_center,
                    voter_area_override=long_area,
                    ward_override="৭",
                )
                second_candidate_path = os.path.join(directory, "candidate-2.pdf")
                second_result = generate_slips_pdf(1, 2, second_candidate_path, orientation="landscape")
                portrait_path = os.path.join(directory, "portrait.pdf")
                generate_slips_pdf(1, 1, portrait_path, orientation="portrait")
            conn.close()
            self.assertEqual(result["total_slips"], 1)
            self.assertEqual(second_result["total_slips"], 1)
            with fitz.open(output_path) as document:
                self.assertGreater(document[0].rect.width, document[0].rect.height)
                self.assertGreaterEqual(len(document[0].get_images()), 2)
                self.assertTrue(any("NotoSansBengali" in font[3]
                                    for font in document[0].get_fonts(full=True)))
                extracted = document[0].get_text()
                self.assertIn("ভোট কেন্দ্র: চরবগা সরকারি প্রাথমিক বিদ্যালয় ও পরীক্ষাকেন্দ্র", extracted)
                self.assertIn("ভোটার এলাকা: পূর্ব চরবগা গ্রাম পশ্চিম পাড়া", extracted)
                self.assertIn("ওয়ার্ড নং: ৭", extracted)
                self.assertIn("ভোট গ্রহণের তারিখ: ২২-১২-২০২৬", extracted)
            with fitz.open(portrait_path) as document:
                self.assertLess(document[0].rect.width, document[0].rect.height)

    def test_existing_database_migrates_template_and_center_columns(self):
        with tempfile.TemporaryDirectory() as directory:
            db_path = os.path.join(directory, "old.db")
            conn = sqlite3.connect(db_path)
            conn.executescript("""
                CREATE TABLE imports (
                    id INTEGER PRIMARY KEY, file_hash TEXT UNIQUE NOT NULL, file_name TEXT NOT NULL,
                    district TEXT NOT NULL, upazila TEXT NOT NULL, union_name TEXT NOT NULL,
                    ward TEXT NOT NULL, voter_area TEXT NOT NULL, gender TEXT NOT NULL,
                    total_pages INTEGER DEFAULT 0, total_crops INTEGER DEFAULT 0,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE voter_crops (
                    id INTEGER PRIMARY KEY, import_id INTEGER NOT NULL, page_num INTEGER NOT NULL,
                    slot_index INTEGER NOT NULL, image_path TEXT NOT NULL
                );
                CREATE TABLE candidates (
                    id INTEGER PRIMARY KEY, name TEXT NOT NULL, position TEXT DEFAULT '',
                    symbol_name TEXT DEFAULT '', slogan_top TEXT DEFAULT '',
                    slogan_bottom TEXT DEFAULT '', photo_path TEXT DEFAULT '',
                    symbol_path TEXT DEFAULT '', election_date TEXT DEFAULT '',
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );
            """)
            conn.close()
            with patch.object(db, "APP_DIR", directory), patch.object(db, "DB_PATH", db_path), \
                    patch.object(db, "CROPS_DIR", os.path.join(directory, "crops")):
                db.init_db()
                conn = db.get_conn()
                try:
                    import_columns = {row[1] for row in conn.execute("PRAGMA table_info(imports)")}
                    candidate_columns = {row[1] for row in conn.execute("PRAGMA table_info(candidates)")}
                    crop_columns = {row[1] for row in conn.execute("PRAGMA table_info(voter_crops)")}
                finally:
                    conn.close()
            self.assertIn("polling_center", import_columns)
            self.assertIn("template_path", candidate_columns)
            self.assertIn("template_layout", candidate_columns)
            self.assertIn("original_serial", crop_columns)
            self.assertIn("crop_geometry", crop_columns)
            self.assertIn("manual_adjusted", crop_columns)

    def test_storage_root_setting_round_trips(self):
        with tempfile.TemporaryDirectory() as directory:
            db_path = os.path.join(directory, "settings.db")
            with patch.object(db, "APP_DIR", directory), patch.object(db, "DB_PATH", db_path), \
                    patch.object(db, "CROPS_DIR", os.path.join(directory, "crops")):
                db.init_db()
                db.set_setting("storage_root", os.path.join(directory, "VoterData"))
                self.assertEqual(db.get_setting("storage_root"), os.path.join(directory, "VoterData"))

    def test_database_backup_and_restore_round_trip(self):
        with tempfile.TemporaryDirectory() as directory:
            db_path = os.path.join(directory, "settings.db")
            backup_path = os.path.join(directory, "backup.sqlite3")
            with patch.object(db, "APP_DIR", directory), patch.object(db, "DB_PATH", db_path), \
                    patch.object(db, "CROPS_DIR", os.path.join(directory, "crops")):
                db.init_db()
                db.set_setting("quality_dpi", "200")
                db.backup_database(backup_path)
                db.set_setting("quality_dpi", "150")
                db.restore_database(backup_path)
                self.assertEqual(db.get_setting("quality_dpi"), "200")

    def test_pdf_settings_round_trip_and_validation(self):
        from voterslip_engine import rpc
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(db, "APP_DIR", directory), patch.object(
                    db, "DB_PATH", os.path.join(directory, "settings.db")), patch.object(
                    db, "CROPS_DIR", os.path.join(directory, "crops")):
                db.init_db()
                with patch.object(rpc, "get_conn", db.get_conn):
                    defaults = rpc.handle_request("get_settings", {})
                    self.assertEqual(defaults["quality_dpi"], 200)
                    self.assertIn(defaults["default_print_mode"], ("normal", "cut_stack"))
                    rpc.handle_request("save_pdf_settings", {
                        "quality_dpi": 200, "default_page_size": "LEGAL",
                        "default_orientation": "landscape", "default_per_page": 6,
                        "default_print_mode": "cut_stack",
                    })
                    settings = rpc.handle_request("get_settings", {})
                    self.assertEqual(settings["quality_dpi"], 200)
                    self.assertEqual(settings["default_page_size"], "LEGAL")
                    self.assertEqual(settings["default_orientation"], "landscape")
                    self.assertEqual(settings["default_per_page"], 6)
                    self.assertEqual(settings["default_print_mode"], "cut_stack")
                    with self.assertRaises(ValueError):
                        rpc.handle_request("save_pdf_settings", {"quality_dpi": 175})
                    for dpi in (75, 100, 150, 200, 300):
                        rpc.handle_request("save_pdf_settings", {
                            "quality_dpi": dpi, "default_page_size": "A4",
                            "default_orientation": "auto", "default_per_page": 4,
                        })
                        self.assertEqual(
                            rpc.handle_request("get_settings", {})["quality_dpi"], dpi
                        )

    def test_candidate_duplicate_is_blocked_but_existing_profile_can_be_edited(self):
        from voterslip_engine import rpc
        with tempfile.TemporaryDirectory() as directory:
            db_path = os.path.join(directory, "candidates.db")
            with patch.object(db, "APP_DIR", directory), patch.object(db, "DB_PATH", db_path), \
                    patch.object(db, "CROPS_DIR", os.path.join(directory, "crops")):
                db.init_db()
                with patch.object(rpc, "get_conn", db.get_conn):
                    created = rpc.handle_request("save_candidate", {
                        "name": "পরীক্ষার্থী", "position": "সদস্য", "symbol_name": "প্রতীক"
                    })
                    with self.assertRaisesRegex(ValueError, "আগে থেকেই রয়েছে"):
                        rpc.handle_request("save_candidate", {
                            "name": "  পরীক্ষার্থী ", "position": "সদস্য", "symbol_name": "প্রতীক"
                        })
                    edited = rpc.handle_request("save_candidate", {
                        "id": created["id"], "name": "পরীক্ষার্থী",
                        "position": "সদস্য", "symbol_name": "প্রতীক"
                    })
                self.assertTrue(edited["updated"])

    def test_batch_generation_forwards_current_metadata_to_single_export(self):
        import sqlite3
        from unittest.mock import patch
        from voterslip_engine import generate as generate_module
        with tempfile.TemporaryDirectory() as directory:
            conn = sqlite3.connect(":memory:")
            conn.row_factory = sqlite3.Row
            conn.executescript("""
                CREATE TABLE candidates (id INTEGER PRIMARY KEY, name TEXT);
                CREATE TABLE imports (id INTEGER PRIMARY KEY, gender TEXT, district TEXT,
                    upazila TEXT, union_name TEXT, ward TEXT, polling_center TEXT, voter_area TEXT);
                INSERT INTO candidates VALUES (1, 'প্রার্থী');
                INSERT INTO imports VALUES (1, 'male', 'লক্ষ্মীপুর', 'রায়পুর', 'সোনাপুর',
                    '৭', 'চরবগা সরকারি প্রাথমিক বিদ্যালয়', 'চর বগা');
            """)
            with patch.object(generate_module, "get_conn", return_value=conn), \
                 patch.object(generate_module, "generate_slips_pdf", return_value={"total_slips": 1}) as mocked:
                result = generate_batch_pdfs([1], 1, directory, per_page=4)
            self.assertEqual(result["files_generated"], 1)
            kwargs = mocked.call_args.kwargs
            self.assertEqual(kwargs["polling_center"], "চরবগা সরকারি প্রাথমিক বিদ্যালয়")
            self.assertIsNone(kwargs["voter_area_override"])
            self.assertIsNone(kwargs["ward_override"])
            conn.close()

    def test_batch_generation_preserves_explicit_metadata_override(self):
        import sqlite3
        from unittest.mock import patch
        from voterslip_engine import generate as generate_module
        with tempfile.TemporaryDirectory() as directory:
            conn = sqlite3.connect(":memory:")
            conn.row_factory = sqlite3.Row
            conn.executescript("""
                CREATE TABLE candidates (id INTEGER PRIMARY KEY, name TEXT);
                CREATE TABLE imports (id INTEGER PRIMARY KEY, gender TEXT, district TEXT,
                    upazila TEXT, union_name TEXT, ward TEXT, polling_center TEXT, voter_area TEXT);
                INSERT INTO candidates VALUES (1, 'প্রার্থী');
                INSERT INTO imports VALUES (1, 'male', 'লক্ষ্মীপুর', 'রায়পুর', 'সোনাপুর',
                    '৭', 'পুরোনো কেন্দ্র', 'পুরোনো এলাকা');
            """)
            with patch.object(generate_module, "get_conn", return_value=conn), \
                 patch.object(generate_module, "generate_slips_pdf", return_value={"total_slips": 1}) as mocked:
                generate_batch_pdfs([1], 1, directory, per_page=4,
                    polling_center_override="চরবগা সরকারি প্রাথমিক বিদ্যালয়",
                    voter_area_override="চর বগা", ward_override="৭")
            kwargs = mocked.call_args.kwargs
            self.assertEqual(kwargs["polling_center"], "চরবগা সরকারি প্রাথমিক বিদ্যালয়")
            self.assertEqual(kwargs["voter_area_override"], "চর বগা")
            self.assertEqual(kwargs["ward_override"], "৭")
            conn.close()

if __name__ == '__main__':
    unittest.main()

