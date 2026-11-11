export function parseCsv(text: string): string[][] {
  text = text.replace(/^\uFEFF/, "");
  if (text.length > 8 * 1024 * 1024)
    throw new Error("CSV files are limited to 8 MB.");
  const rows: string[][] = [],
    row: string[] = [];
  let cell = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += c;
      continue;
    }
    if (c === '"') {
      if (cell || closed) throw new Error("Unexpected quote in CSV.");
      quoted = true;
    } else if (c === "," || c === "\r" || c === "\n") {
      row.push(cell);
      cell = "";
      closed = false;
      if (c !== ",") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        if (row.some((v) => v !== "")) rows.push([...row]);
        row.length = 0;
      }
    } else {
      if (closed) throw new Error("Unexpected text after CSV quote.");
      cell += c;
    }
  }
  if (quoted) throw new Error("A CSV quoted field is unfinished.");
  if (cell || row.length || closed) {
    row.push(cell);
    rows.push(row);
  }
  if (rows.length > 10001) throw new Error("Import at most 10,000 data rows.");
  if (rows[0]?.[0]) rows[0][0] = rows[0][0].replace(/^\uFEFF/, "");
  if (rows.some((r) => r.length !== rows[0].length))
    throw new Error("CSV rows must have the same number of columns.");
  return rows;
}
export function writeCsv(rows: string[][]) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row.map((v) => '"' + v.replaceAll('"', '""') + '"').join(","),
      )
      .join("\r\n")
  );
}
