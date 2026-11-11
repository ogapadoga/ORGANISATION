import hashlib
import json
import os
from pathlib import Path
import sqlite3

root = Path(os.environ["LOCALAPPDATA"]) / "com.local.organisation"
source = root / "catalogue.sqlite3"
connection = sqlite3.connect(f"file:{source.as_posix()}?mode=ro", uri=True)
connection.row_factory = sqlite3.Row
try:
    rows = [dict(row) for row in connection.execute("SELECT * FROM portraits ORDER BY id")]
    report = {
        "database": str(source),
        "resolved": str(source.resolve()),
        "quick_check": connection.execute("PRAGMA quick_check").fetchone()[0],
        "count": len(rows),
        "sections": [dict(row) for row in connection.execute(
            "SELECT section_id, COUNT(*) AS count FROM portraits GROUP BY section_id"
        )],
        "dummy_count": connection.execute(
            "SELECT COUNT(*) FROM portraits WHERE display_name LIKE 'Dummy %'"
        ).fetchone()[0],
        "digest": hashlib.sha256(json.dumps(rows, sort_keys=True, ensure_ascii=False).encode()).hexdigest(),
    }
finally:
    connection.close()

output = Path(__file__).resolve().parents[1] / "evidence" / "real-catalogue-inspect.json"
output.write_text(json.dumps(report, indent=2), encoding="utf-8")
