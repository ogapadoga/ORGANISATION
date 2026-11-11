"""Read-only inspection; run via Explorer to avoid packaged AppData redirection."""
import json
import os
from pathlib import Path
import sqlite3

project = Path(__file__).resolve().parents[1]
path = Path(os.environ["LOCALAPPDATA"]) / "com.local.organisation" / "catalogue.sqlite3"
resolved = path.resolve()
if "packages" in {part.lower() for part in resolved.parts}:
    raise RuntimeError("Refusing redirected catalogue; use the Explorer broker")
with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
    db.row_factory = sqlite3.Row
    sections = []
    for section in db.execute("SELECT id,name FROM sections ORDER BY position"):
        rows = [dict(r) for r in db.execute("SELECT id,display_name,sort_order,linked_folder_path,notes,thumbnail_path FROM portraits WHERE section_id=? ORDER BY sort_order,id", (section["id"],))]
        sections.append({**dict(section), "count":len(rows), "first_names":[r["display_name"] for r in rows[:3]], "outside_first_30":[{"id":r["id"],"name":r["display_name"],"linked":bool(r["linked_folder_path"]),"notes":r["notes"][:200]} for r in rows[30:] if r["linked_folder_path"] or not r["display_name"].lower().startswith(("unnamed ","dummy ","portrait "))]})
    report = {"status":"INSPECTED","catalogue":str(resolved),"schema":db.execute("PRAGMA user_version").fetchone()[0],"sections":sections,"integrity":db.execute("PRAGMA quick_check").fetchone()[0]}
(project / "evidence" / "reduce-roster-30-preview.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
