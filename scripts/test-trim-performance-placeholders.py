import importlib.util
import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("trim", Path(__file__).with_name("trim-performance-placeholders.py"))
trim = importlib.util.module_from_spec(spec)
spec.loader.exec_module(trim)


class TrimTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="organisation-trim-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.manifest = self.root / "original.json"
        ids = [f"test-{section}-{number}" for section in trim.SECTIONS for number in range(1, 1001)]
        self.manifest.write_text(json.dumps({"status": "PASS", "added_count": 3000, "added_ids": ids,
            "backup": str(self.root / "performance-placeholders-fixture")}), encoding="utf-8")
        (self.root / "thumbnails").mkdir()
        (self.root / "thumbnails" / "protected.png").write_bytes(b"protected image bytes")
        self.linked = self.root / "User Folder with spaces"
        self.linked.mkdir()
        (self.linked / "keep.txt").write_bytes(b"user file bytes")
        with sqlite3.connect(self.root / "catalogue.sqlite3") as db:
            for migration in sorted((trim.PROJECT / "src-tauri" / "migrations").glob("*.sql")):
                db.executescript(migration.read_text(encoding="utf-8"))
            for index, (section, label) in enumerate(trim.SECTIONS.items()):
                db.execute("INSERT INTO sections VALUES (?,?,?, ?,1,'created','updated')", (section,label,"#ffffff",index))
                for number in range(1, 1001):
                    db.execute("INSERT INTO portraits (id,section_id,display_name,notes,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,'created','reordered')",
                        (f"test-{section}-{number}", section, f"Dummy {label} {number:04d}", "Performance test placeholder (performance-placeholders-fixture)",number+34))
                for number in range(34 if section == "blush" else 33):
                    db.execute("INSERT INTO portraits (id,section_id,display_name,sort_order,created_at,updated_at) VALUES (?,?,?,?,'created','updated')",
                        (f"original-{section}-{number}",section,f"Original {label} {number}",number))
            db.execute("UPDATE portraits SET display_name='My edited name' WHERE id='test-blush-1000'")
            db.execute("UPDATE portraits SET thumbnail_path=? WHERE id='test-powder-1000'",(str(self.root / "thumbnails" / "protected.png"),))
            db.execute("UPDATE portraits SET linked_folder_path=? WHERE id='test-cream-1000'",(str(self.linked),))
            db.execute("INSERT INTO portrait_crops VALUES ('test-blush-999','protected.png','{}')")
            db.execute("INSERT INTO tags (id,name,name_key,slug,sort_order,created_at,updated_at) VALUES ('tag','Saved tag','saved tag','saved-tag',0,'created','updated')")
            db.execute("INSERT INTO portrait_tags VALUES ('test-powder-999','tag',0)")
        self.no_app = patch.object(trim.subprocess,"run", return_value=subprocess.CompletedProcess([],0,'"unrelated.exe","1"\n',''))
        self.no_app.start()
        self.addCleanup(self.no_app.stop)

    def snapshot(self):
        with sqlite3.connect(self.root / "catalogue.sqlite3") as db:
            db.row_factory = sqlite3.Row
            return trim.snapshot(db)

    def test_reduce_to_300_with_backup_preserves_all_edited_records_and_media(self):
        before = self.snapshot()
        report = trim.run(self.root,self.manifest,True)
        self.assertEqual(report["status"],"PASS")
        self.assertEqual(report["after"],{section:300 for section in trim.SECTIONS})
        self.assertEqual(report["removal_count"],2200)
        removed = set(report["removed_ids"])
        protected = {"test-blush-1000","test-powder-1000","test-cream-1000","test-blush-999","test-powder-999"}
        self.assertTrue(removed.isdisjoint(protected))
        self.assertTrue(all(not portrait_id.startswith("original-") for portrait_id in removed))
        after = self.snapshot()
        self.assertEqual(after,{**before,"portraits":[row for row in before["portraits"] if row["id"] not in removed]})
        with sqlite3.connect(Path(report["backup"]) / "catalogue.sqlite3") as db:
            db.row_factory = sqlite3.Row
            self.assertEqual(trim.snapshot(db),before)
        self.assertEqual((self.linked / "keep.txt").read_bytes(), b"user file bytes")
        self.assertEqual((Path(report["backup"]) / "thumbnails" / "protected.png").read_bytes(),b"protected image bytes")

    def test_inspect_does_not_change_data_and_backup_failure_aborts_removal(self):
        before = self.snapshot()
        report = trim.run(self.root,self.manifest)
        self.assertEqual(report["removal_count"],2200)
        self.assertEqual(self.snapshot(),before)
        with patch.object(trim.shutil,"copytree",side_effect=OSError("fixture backup failure")):
            with self.assertRaisesRegex(OSError,"fixture backup failure"):
                trim.run(self.root,self.manifest,True)
        self.assertEqual(self.snapshot(),before)

    def test_refuses_to_remove_edited_cards_when_insufficient_placeholders(self):
        with sqlite3.connect(self.root / "catalogue.sqlite3") as db:
            db.execute("UPDATE portraits SET notes='User notes' WHERE section_id='blush'")
        before = self.snapshot()
        with self.assertRaisesRegex(RuntimeError,"Not enough untouched placeholders"):
            trim.run(self.root,self.manifest,True)
        self.assertEqual(self.snapshot(),before)


if __name__ == "__main__":
    unittest.main()
