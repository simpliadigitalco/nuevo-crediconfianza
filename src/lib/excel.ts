import * as XLSX from "xlsx";

export interface ExcelSheet {
  name: string;
  rows: Array<Record<string, unknown>>;
}

function autoWidth(rows: Array<Record<string, unknown>>): XLSX.ColInfo[] {
  if (!rows.length) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((k) => {
    let max = k.length;
    for (const r of rows) {
      const v = r[k];
      const len = v == null ? 0 : String(v).length;
      if (len > max) max = len;
    }
    return { wch: Math.min(Math.max(max + 2, 10), 40) };
  });
}

/** Build & trigger download of an xlsx file with one or more sheets. */
export function downloadExcel(filename: string, sheets: ExcelSheet[]) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows);
    ws["!cols"] = autoWidth(s.rows);
    ws["!freeze"] = { xSplit: 0, ySplit: 1 } as never;
    // Freeze first row using the standard pane property
    (ws as { "!views"?: unknown[] })["!views"] = [
      { state: "frozen", ySplit: 1 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  const stamp = new Date().toISOString().slice(0, 10);
  const name = filename.endsWith(".xlsx")
    ? filename.replace(/\.xlsx$/, `_${stamp}.xlsx`)
    : `${filename}_${stamp}.xlsx`;
  XLSX.writeFile(wb, name, { compression: true });
}
