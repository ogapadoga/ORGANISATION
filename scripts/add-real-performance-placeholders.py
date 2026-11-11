"""Add reversible stress-test cards from an ordinary Explorer-launched process.

Codex's packaged process sees a redirected AppData copy. Launch this script with
the Explorer ShellExecute broker so it edits the catalogue used by the desktop app.
"""

import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
from datetime import datetime, timezone
from uuid import uuid4


if sys.argv[1:] != ["--apply"]:
    raise SystemExit("Pass --apply to add the performance placeholders")

root = Path(os.environ["LOCALAPPDATA"]) / "com.local.organisation"
source = root / "catalogue.sqlite3"
token = "performance-placeholders-" + datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
backup_root = root / "backups" / token
backup_root.mkdir(parents=True, exist_ok=False)
sections = (("blush", "Blush"), ("powder", "Powder"), ("cream", "Cream"))


def original_rows(connection):
    return connection.execute("SELECT * FROM portraits ORDER BY id").fetchall()


def digest(rows):
    return hashlib.sha256(repr(rows).encode("utf-8")).hexdigest()


def counts(connection):
    return dict(connection.execute(
        "SELECT section_id, COUNT(*) FROM portraits GROUP BY section_id"
    ).fetchall())


connection = sqlite3.connect(source, timeout=30)
try:
    if connection.execute("PRAGMA quick_check").fetchone()[0] != "ok":
        raise RuntimeError("Original catalogue failed integrity check")
    before = counts(connection)
    if before != {"blush": 34, "powder": 33, "cream": 33}:
        raise RuntimeError(f"Unexpected starting counts: {before}")
    if connection.execute(
        "SELECT COUNT(*) FROM portraits WHERE notes LIKE 'Performance test placeholder (%'"
    ).fetchone()[0]:
        raise RuntimeError("Existing performance test cards detected")
    original = original_rows(connection)
    original_ids = {row[0] for row in original}
    original_digest = digest(original)

    backup_connection = sqlite3.connect(backup_root / "catalogue.sqlite3")
    try:
        connection.backup(backup_connection)
        if backup_connection.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise RuntimeError("Backup failed integrity check")
        if digest(original_rows(backup_connection)) != original_digest:
            raise RuntimeError("Backup differs from source")
    finally:
        backup_connection.close()

    photo_root = root / "thumbnails"
    backup_photos = backup_root / "thumbnails"
    shutil.copytree(photo_root, backup_photos)
    originals = sorted(path.name for path in photo_root.iterdir() if path.is_file())
    copies = sorted(path.name for path in backup_photos.iterdir() if path.is_file())
    if originals != copies:
        raise RuntimeError("App-managed photo backup does not match source")

    added = []
    connection.execute("BEGIN IMMEDIATE")
    try:
        if digest(original_rows(connection)) != original_digest:
            raise RuntimeError("Catalogue changed during backup")
        for section, label in sections:
            start = connection.execute(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM portraits WHERE section_id = ?",
                (section,),
            ).fetchone()[0]
            for number in range(1, 1001):
                portrait_id = str(uuid4())
                name = f"Dummy {label} {number:04d}"
                connection.execute(
                    "INSERT INTO portraits "
                    "(id, section_id, display_name, notes, sort_order, created_at, updated_at) "
                    "VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))",
                    (portrait_id, section, name, f"Performance test placeholder ({token})", start + number - 1),
                )
                added.append(portrait_id)
        after = counts(connection)
        if after != {"blush": 1034, "powder": 1033, "cream": 1033}:
            raise RuntimeError(f"Unexpected inserted counts: {after}")
        remaining_original = [row for row in original_rows(connection) if row[0] in original_ids]
        if digest(remaining_original) != original_digest:
            raise RuntimeError("Existing portrait records changed")
        connection.commit()
    except BaseException:
        connection.rollback()
        raise
finally:
    connection.close()

verification = sqlite3.connect(source, timeout=30)
try:
    if verification.execute("PRAGMA quick_check").fetchone()[0] != "ok":
        raise RuntimeError("Final catalogue failed integrity check")
    if counts(verification) != after:
        raise RuntimeError("Inserted counts not visible to a fresh connection")
    if digest([row for row in original_rows(verification) if row[0] in original_ids]) != original_digest:
        raise RuntimeError("Existing portraits changed after commit")
finally:
    verification.close()

report = {
    "status": "PASS",
    "catalogue": str(source),
    "backup": str(backup_root),
    "original_digest": original_digest,
    "before": before,
    "after": after,
    "added_count": len(added),
    "added_ids": added,
    "backup_photo_count": len(copies),
}
output = Path(__file__).resolve().parents[1] / "evidence" / "real-performance-placeholders.json"
output.write_text(json.dumps(report, indent=2), encoding="utf-8")
