import os
import shutil
import json
from pathlib import Path
import fitz
from PIL import Image
from .db import (
    init_db, get_conn, CROPS_DIR, get_setting, set_setting, APP_DIR,
    backup_database, restore_database,
)
from .importer import import_voter_pdf, preview_voter_pdf, preview_crop_samples
from .generate import generate_slips_pdf, generate_batch_pdfs

init_db()

def handle_request(method: str, params: dict):
    if method == "ping":
        return {"ok": True}

    if method == "get_settings":
        return {
            "storage_root": get_setting("storage_root", os.path.join(APP_DIR, "data")),
            "font_family": "Noto Sans Bengali",
            "quality_dpi": int(get_setting("quality_dpi", "200")),
            "default_page_size": get_setting("default_page_size", "A4"),
            "default_orientation": get_setting("default_orientation", "auto"),
            "default_per_page": int(get_setting("default_per_page", "4")),
            "default_print_mode": get_setting("default_print_mode", "normal"),
        }

    if method == "save_pdf_settings":
        quality_dpi = int(params.get("quality_dpi", 200))
        page_size = str(params.get("default_page_size", "A4")).upper()
        orientation = str(params.get("default_orientation", "auto")).lower()
        per_page = int(params.get("default_per_page", 4))
        print_mode = str(params.get("default_print_mode", "normal")).strip().lower().replace("-", "_")
        if quality_dpi not in {75, 100, 150, 200, 300}:
            raise ValueError("PDF মান 75, 100, 150, 200 অথবা 300 DPI হতে হবে")
        if page_size not in {"A4", "LEGAL", "LETTER"}:
            raise ValueError("অসমর্থিত পেজ সাইজ")
        if orientation not in {"auto", "portrait", "landscape"}:
            raise ValueError("অসমর্থিত পেজ অভিমুখ")
        if per_page not in {1, 2, 4, 6, 8, 10}:
            raise ValueError("প্রতি পৃষ্ঠায় স্লিপের সংখ্যা সঠিক নয়")
        if print_mode not in {"normal", "cut_stack"}:
            raise ValueError("Print mode Normal অথবা Cut & Stack হতে হবে")
        with get_conn() as conn:
            conn.executemany(
                "INSERT INTO app_settings(key,value) VALUES(?,?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                [
                    ("quality_dpi", str(quality_dpi)),
                    ("default_page_size", page_size),
                    ("default_orientation", orientation),
                    ("default_per_page", str(per_page)),
                    ("default_print_mode", print_mode),
                ],
            )
        return {"saved": True}

    if method == "backup_database":
        return backup_database(params["output_path"])

    if method == "restore_database":
        result = restore_database(params["input_path"])
        init_db()
        return result

    if method == "set_storage_root":
        root = str(params.get("storage_root", "")).strip()
        if not root:
            raise ValueError("সংরক্ষণের ড্রাইভ/ফোল্ডার নির্বাচন করুন")
        path = Path(root).expanduser().resolve()
        path.mkdir(parents=True, exist_ok=True)
        if not path.is_dir():
            raise ValueError("নির্বাচিত সংরক্ষণ ফোল্ডারটি ব্যবহারযোগ্য নয়")
        set_setting("storage_root", str(path))
        return {"storage_root": str(path), "saved": True}

    if method == "get_stats":
        with get_conn() as conn:
            imp_count = conn.execute("SELECT COUNT(*) FROM imports").fetchone()[0]
            crop_count = conn.execute("SELECT COALESCE(SUM(total_crops), 0) FROM imports").fetchone()[0]
            cand_count = conn.execute("SELECT COUNT(*) FROM candidates").fetchone()[0]
            return {"imports": imp_count, "crops": crop_count, "candidates": cand_count}

    if method == "get_imports":
        with get_conn() as conn:
            rows = conn.execute("""
                SELECT i.*,
                    (SELECT COUNT(*) FROM voter_crops c
                     WHERE c.import_id=i.id AND TRIM(COALESCE(c.original_serial, '')) <> '') AS serial_verified_count,
                    (SELECT COUNT(*) FROM voter_crops c
                     WHERE c.import_id=i.id AND TRIM(COALESCE(c.original_serial, '')) = '') AS serial_unverified_count,
                    (SELECT COUNT(*) FROM (
                        SELECT original_serial FROM voter_crops c
                        WHERE c.import_id=i.id AND TRIM(COALESCE(c.original_serial, '')) <> ''
                        GROUP BY original_serial HAVING COUNT(*) > 1
                    )) AS duplicate_serial_count
                FROM imports i
                ORDER BY union_name, ward, polling_center, gender, id DESC
            """).fetchall()
            return [dict(r) for r in rows]

    if method == "update_import_metadata":
        import_id = int(params["import_id"])
        values = (
            str(params.get("district", "")).strip(),
            str(params.get("upazila", "")).strip(),
            str(params.get("union_name", "")).strip(),
            str(params.get("ward", "")).strip(),
            str(params.get("polling_center", "")).strip(),
            str(params.get("voter_area", "")).strip(),
            import_id,
        )
        if not all(values[:4]) or not values[5]:
            raise ValueError("জেলা, উপজেলা, ইউনিয়ন, ওয়ার্ড ও ভোটার এলাকা পূরণ করুন")
        with get_conn() as conn:
            cur = conn.execute(
                "UPDATE imports SET district=?, upazila=?, union_name=?, ward=?, polling_center=?, voter_area=? WHERE id=?",
                values,
            )
            if cur.rowcount != 1:
                raise ValueError("নির্বাচিত ভোটার তালিকা পাওয়া যায়নি")
        return {"updated": True, "import_id": import_id}

    if method == "get_import_crops":
        import_id = int(params["import_id"])
        with get_conn() as conn:
            rows = conn.execute(
                "SELECT id, page_num, slot_index, original_serial, crop_geometry, "
                "manual_adjusted, image_path FROM voter_crops "
                "WHERE import_id=? ORDER BY page_num ASC, slot_index ASC",
                (import_id,)
            ).fetchall()
        return [dict(row) for row in rows]

    if method == "update_crop_geometry":
        """Persist crop coordinates only; never create per-voter image files."""
        crop_id = int(params["crop_id"])
        geometry = params.get("geometry")
        if not isinstance(geometry, dict):
            raise ValueError("ভোটার ক্রপের geometry সঠিক নয়")
        x = float(geometry["x"])
        y = float(geometry["y"])
        w = float(geometry["w"])
        h = float(geometry["h"])
        if not (0 <= x <= 1 and 0 <= y <= 1 and w > 0 and h > 0 and x + w <= 1 and y + h <= 1):
            raise ValueError("ক্রপের সীমা PDF পৃষ্ঠার বাইরে")
        with get_conn() as conn:
            row = conn.execute(
                "SELECT c.id, i.source_path FROM voter_crops c "
                "JOIN imports i ON i.id=c.import_id WHERE c.id=?", (crop_id,)
            ).fetchone()
            if not row:
                raise ValueError("ভোটার ক্রপ পাওয়া যায়নি")
            source_path = str(row["source_path"] or "")
            if not source_path or not os.path.isfile(source_path):
                raise FileNotFoundError("মূল ভোটার PDF পাওয়া যায়নি")
            conn.execute(
                "UPDATE voter_crops SET crop_geometry=?, manual_adjusted=1 WHERE id=?",
                (json.dumps({"x": x, "y": y, "w": w, "h": h}, ensure_ascii=False), crop_id),
            )
        return {"updated": True, "crop_id": crop_id, "image_saved": False}

    if method == "delete_import":
        with get_conn() as conn:
            row = conn.execute("SELECT file_hash, source_path FROM imports WHERE id = ?", (params["id"],)).fetchone()
            conn.execute("DELETE FROM imports WHERE id = ?", (params["id"],))
            if row:
                source_path = str(row["source_path"] or "")
                if source_path:
                    record_dir = Path(source_path).parent
                    # New imports keep original PDF and crop folder together.
                    if record_dir.name == row["file_hash"][:16]:
                        shutil.rmtree(record_dir, ignore_errors=True)
                    elif os.path.isfile(source_path):
                        try:
                            os.remove(source_path)
                        except OSError:
                            pass
            return {"deleted": True}

    if method == "preview_crop_samples":
        return preview_crop_samples(
            file_path=params["file_path"],
            skip_first_page=bool(params.get("skip_first_page", True)),
            sample_count=int(params.get("sample_count", 1)),
        )

    if method == "preview_voter_pdf":
        return preview_voter_pdf(
            file_path=params["file_path"],
            skip_first_page=bool(params.get("skip_first_page", True)),
            dpi=int(params.get("dpi", 100)),
            cols=int(params.get("cols", 0)),
            rows=int(params.get("rows", 0)),
            margin_top_pct=float(params.get("margin_top_pct", 0.08)),
            margin_bottom_pct=float(params.get("margin_bottom_pct", 0.06)),
            margin_left_pct=float(params.get("margin_left_pct", 0.03)),
            margin_right_pct=float(params.get("margin_right_pct", 0.03)),
        )

    if method == "export_import_pdf":
        with get_conn() as conn:
            row = conn.execute(
                "SELECT file_name, source_path FROM imports WHERE id = ?", (int(params["id"]),)
            ).fetchone()
        if not row:
            raise ValueError("ইম্পোর্ট রেকর্ড পাওয়া যায়নি")
        source_path = str(row["source_path"] or "")
        if not source_path or not os.path.isfile(source_path):
            raise FileNotFoundError("সংরক্ষিত মূল PDF পাওয়া যায়নি")
        output_path = str(params["output_path"])
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        shutil.copy2(source_path, output_path)
        return {"output_path": output_path, "file_name": row["file_name"]}

    if method == "import_pdf":
        return import_voter_pdf(
            file_path=params["file_path"],
            district=params["district"],
            upazila=params["upazila"],
            union_name=params["union_name"],
            ward=params["ward"],
            polling_center=params.get("polling_center", ""),
            voter_area=params["voter_area"],
            gender=params["gender"],
            cols=int(params.get("cols", 3)),
            rows=int(params.get("rows", 5)),
            skip_first_page=bool(params.get("skip_first_page", True)),
            dpi=int(params.get("dpi", 155)),
            crop_top_pct=float(params.get("crop_top_pct", 0.03)),
            crop_bottom_pct=float(params.get("crop_bottom_pct", 0.03)),
            crop_left_pct=float(params.get("crop_left_pct", 0.025)),
            crop_right_pct=float(params.get("crop_right_pct", 0.025)),
            auto_trim_crop=bool(params.get("auto_trim_crop", True)),
        )

    if method == "get_candidates":
        with get_conn() as conn:
            rows = conn.execute("SELECT * FROM candidates ORDER BY id DESC").fetchall()
            return [dict(r) for r in rows]

    if method == "save_candidate":
        with get_conn() as conn:
            values = (
                params["name"], params.get("position", ""), params.get("symbol_name", ""),
                params.get("slogan_top", ""), params.get("slogan_bottom", ""),
                params.get("photo_path", ""), params.get("symbol_path", ""),
                params.get("template_path", ""), params.get("template_layout", "{}"),
                params.get("election_date", "")
            )
            if not str(values[0]).strip():
                raise ValueError("প্রার্থীর নাম লিখুন")
            candidate_key = tuple(str(value or "").strip().casefold()
                                  for value in (values[0], values[1], values[2]))
            for existing in conn.execute(
                "SELECT id, name, position, symbol_name FROM candidates"
            ).fetchall():
                if params.get("id") and int(existing["id"]) == int(params["id"]):
                    continue
                existing_key = tuple(str(existing[field] or "").strip().casefold()
                                     for field in ("name", "position", "symbol_name"))
                if candidate_key == existing_key:
                    raise ValueError("একই নাম, পদবী ও প্রতীকের প্রার্থী আগে থেকেই রয়েছে")
            if params.get("id"):
                conn.execute("""UPDATE candidates SET name=?, position=?, symbol_name=?, slogan_top=?,
                    slogan_bottom=?, photo_path=?, symbol_path=?, template_path=?, template_layout=?,
                    election_date=? WHERE id=?""",
                    (*values, int(params["id"])))
                return {"id": int(params["id"]), "updated": True}
            cur = conn.execute("""INSERT INTO candidates
                (name, position, symbol_name, slogan_top, slogan_bottom, photo_path, symbol_path,
                 template_path, template_layout, election_date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""", values)
            return {"id": cur.lastrowid, "updated": False}

    if method == "delete_candidate":
        with get_conn() as conn:
            conn.execute("DELETE FROM candidates WHERE id = ?", (params["id"],))
            return {"deleted": True}

    if method == "generate_pdf":
        return generate_slips_pdf(
            import_id=int(params["import_id"]),
            candidate_id=int(params["candidate_id"]),
            output_path=params["output_path"],
            per_page=int(params.get("per_page", 4)),
            page_size_name=params.get("page_size", "A4"),
            polling_center=params.get("polling_center"),
            voter_area_override=params.get("voter_area"),
            ward_override=params.get("ward"),
            margin_mm=float(params.get("margin_mm", 5.0)),
            gap_mm=float(params.get("gap_mm", 2.0)),
            orientation=params.get("orientation", "auto"),
            quality_dpi=int(params.get("quality_dpi", get_setting("quality_dpi", "200"))),
            print_mode=params.get("print_mode", get_setting("default_print_mode", "normal")),
        )

    if method == "generate_batch_pdfs":
        return generate_batch_pdfs(
            import_ids=params.get("import_ids", []),
            candidate_id=int(params["candidate_id"]),
            output_dir=params["output_dir"],
            per_page=int(params.get("per_page", 4)),
            page_size_name=params.get("page_size", "A4"),
            polling_center_override=params.get("polling_center"),
            voter_area_override=params.get("voter_area"),
            ward_override=params.get("ward"),
            margin_mm=float(params.get("margin_mm", 5.0)),
            gap_mm=float(params.get("gap_mm", 2.0)),
            orientation=params.get("orientation", "auto"),
            quality_dpi=int(params.get("quality_dpi", get_setting("quality_dpi", "200"))),
            print_mode=params.get("print_mode", get_setting("default_print_mode", "normal")),
        )

    raise ValueError(f"Unknown method: {method}")
