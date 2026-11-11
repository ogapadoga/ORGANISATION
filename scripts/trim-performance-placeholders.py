"""One-off, backed-up reduction of known untouched stress-test records.

Run through Explorer's ShellExecute broker for the real, unredirected catalogue.
Only IDs from the original stress-test manifest are eligible; never remove media.
"""

import argparse
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
from datetime import datetime, timezone
from uuid import uuid4


PROJECT = Path(__file__).resolve().parents[1]
SECTIONS = {"blush": "Blush", "powder": "Powder", "cream": "Cream"}


def table_rows(connection, table):
    # Table names come from SQLite, never from user input. Quote embedded quotes.
    quoted = '"' + table.replace('"', '""') + '"'
    return sorted(
        [dict(row) for row in connection.execute(f"SELECT * FROM {quoted}")],
        key=lambda row: json.dumps(row, sort_keys=True, ensure_ascii=False),
    )


def snapshot(connection):
    tables = [row[0] for row in connection.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )]
    return {table: table_rows(connection, table) for table in tables}


def counts(connection):
    return dict(connection.execute(
        "SELECT section_id,COUNT(*) FROM portraits GROUP BY section_id"
    ).fetchall())


def eligible(row, known_ids, original_notes, tagged, cropped):
    section = row["section_id"]
    return (
        row["id"] in known_ids
        and known_ids[row["id"]] == (section, row["display_name"])
        and row["notes"] == original_notes
        and not row["thumbnail_path"]
        and not row["linked_folder_path"]
        and not row["last_folder_status"]
        and not row["last_opened_at"]
        and row["id"] not in tagged
        and row["id"] not in cropped
    )


def file_manifest(root):
    if not root.is_dir():
        return {}
    return {
        str(path.relative_to(root)): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(root.rglob("*")) if path.is_file()
    }


def run(root, manifest_path, apply=False):
    source = root / "catalogue.sqlite3"
    if not source.is_file():
        raise RuntimeError(f"Existing catalogue not found: {source}")
    original = json.loads(manifest_path.read_text(encoding="utf-8"))
    if original["status"] != "PASS" or original["added_count"] != 3000 or len(set(original["added_ids"])) != 3000:
        raise RuntimeError("Invalid original stress-test ID manifest")
    known_ids = {
        portrait_id: (section, f"Dummy {SECTIONS[section]} {number:04d}")
        for index, section in enumerate(SECTIONS)
        for number, portrait_id in enumerate(original["added_ids"][index * 1000:(index + 1) * 1000], 1)
    }
    original_notes = f"Performance test placeholder ({Path(original['backup']).name})"
    report = {"status": "INSPECTED", "catalogue": str(source), "target_per_column": 300}
    connection = sqlite3.connect(f"file:{source.as_posix()}?mode={'rw' if apply else 'ro'}", uri=True, timeout=30)
    connection.row_factory = sqlite3.Row
    try:
        connection.execute("PRAGMA foreign_keys=ON")
        if connection.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise RuntimeError("Catalogue integrity check failed")
        if connection.execute("PRAGMA foreign_key_check").fetchall():
            raise RuntimeError("Catalogue has broken references")
        before = snapshot(connection)
        before_counts = counts(connection)
        if set(before_counts) != set(SECTIONS):
            raise RuntimeError(f"Unexpected category IDs: {before_counts}")
        tagged = {row["portrait_id"] for row in before["portrait_tags"]}
        cropped = {row["portrait_id"] for row in before["portrait_crops"]}
        candidates = {section: [] for section in SECTIONS}
        for row in before["portraits"]:
            # Reordering can update timestamps on every card; identify untouched
            # placeholders by their actual content and associations instead.
            if eligible(row, known_ids, original_notes, tagged, cropped):
                candidates[row["section_id"]].append(row)
        remove = []
        for section, rows in candidates.items():
            needed = max(0, before_counts[section] - 300)
            if len(rows) < needed:
                raise RuntimeError(f"Not enough untouched placeholders in {section} ({len(rows)} eligible, {needed} needed); refusing to remove edited portraits")
            # Retain the earliest placeholders and their existing order.
            rows.sort(key=lambda row: (row["sort_order"], row["display_name"], row["id"]), reverse=True)
            remove.extend(row["id"] for row in rows[:needed])
        report.update(before=before_counts, eligible={section: len(rows) for section, rows in candidates.items()},
                      removal_count=len(remove), after_planned={section: min(count, 300) for section, count in before_counts.items()})
        if not apply:
            return report
        # Abort if an app window could still have pending writes in memory.
        listing = subprocess.run(["tasklist.exe", "/FO", "CSV", "/NH"], check=True, capture_output=True, text=True)
        running = [row[0] for row in csv.reader(io.StringIO(listing.stdout))
                   if row and row[0].lower().startswith("organisation") and row[0].lower().endswith(".exe")]
        if running:
            raise RuntimeError("Close ORGANISATION first: " + ", ".join(running))
        backup = root / "backups" / ("before-trim-300-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid4().hex[:8])
        backup.mkdir(parents=True, exist_ok=False)
        with sqlite3.connect(backup / "catalogue.sqlite3") as copy:
            connection.backup(copy)
            copy.row_factory = sqlite3.Row
            if snapshot(copy) != before or copy.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                raise RuntimeError("Backup verification failed; no records removed")
        media = file_manifest(root / "thumbnails")
        if (root / "thumbnails").is_dir():
            shutil.copytree(root / "thumbnails", backup / "thumbnails")
        if file_manifest(backup / "thumbnails") != media:
            raise RuntimeError("Photo backup verification failed; no records removed")
        removed_ids = set(remove)
        expected = {**before, "portraits": [row for row in before["portraits"] if row["id"] not in removed_ids]}
        (backup / "trim-manifest.json").write_text(json.dumps({**report, "removed_ids": remove}, indent=2), encoding="utf-8")
        connection.execute("BEGIN IMMEDIATE")
        try:
            if snapshot(connection) != before:
                raise RuntimeError("Catalogue changed during backup; no records removed")
            connection.executemany("DELETE FROM portraits WHERE id=?", [(portrait_id,) for portrait_id in remove])
            if snapshot(connection) != expected:
                raise RuntimeError("Unexpected data changes; rolling back")
            if connection.execute("PRAGMA foreign_key_check").fetchall():
                raise RuntimeError("Reference check failed; rolling back")
            connection.commit()
        except BaseException:
            connection.rollback()
            raise
        if file_manifest(root / "thumbnails") != media:
            raise RuntimeError("Managed media changed externally during operation; backup retained")
        if connection.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise RuntimeError("Final integrity check failed; backup retained")
        with sqlite3.connect(f"file:{source.as_posix()}?mode=ro", uri=True) as fresh:
            fresh.row_factory = sqlite3.Row
            if snapshot(fresh) != expected:
                raise RuntimeError("Fresh connection verification failed; backup retained")
            report["after"] = counts(fresh)
        report.update(status="PASS", backup=str(backup), removed_ids=remove, media_unchanged=True,
                      protected_rows_unchanged=True, other_tables_unchanged=True)
        return report
    finally:
        connection.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--data-root", type=Path, default=Path(os.environ["LOCALAPPDATA"]) / "com.local.organisation")
    parser.add_argument("--manifest", type=Path, default=PROJECT / "evidence" / "real-performance-placeholders.json")
    parser.add_argument("--report", type=Path, default=PROJECT / "evidence" / "trim-placeholders-300.json")
    args = parser.parse_args()
    try:
        result = run(args.data_root, args.manifest, args.apply)
    except Exception as error:
        result = {"status": "FAIL", "error": str(error), "catalogue": str(args.data_root)}
    args.report.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps({key: value for key, value in result.items() if key != "removed_ids"}, indent=2))
    raise SystemExit(1 if result["status"] == "FAIL" else 0)
