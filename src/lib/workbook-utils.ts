"use client";

// Small browser-side Excel-reading helpers built on exceljs, replacing the
// couple of one-line `xlsx` helpers (`sheet_to_csv`, `sheet_to_json`) that
// the lead-upload forms used to lean on. See src/lib/tele-sales-data-upload.ts
// for why `xlsx` was dropped (an unpatched Prototype Pollution / ReDoS
// vulnerability) — these two client-side spots carry far less risk than
// that server-side one (any issue would only affect the uploading person's
// own browser tab), so they use exceljs's plain (non-streaming) loader
// rather than its streaming reader, which needs a Node stream.
import ExcelJS from "exceljs";

// A cell's value isn't always a plain string/number/Date — a hyperlink cell
// is `{ text, hyperlink }`, a rich-text cell is `{ richText: [...] }`, and a
// formula cell is `{ formula, result }`. Reduce any of these to the plain
// display value callers actually want.
function plainCellValue(value: unknown): unknown {
  if (value && typeof value === "object") {
    if ("result" in value) return (value as { result: unknown }).result;
    if ("richText" in value) {
      return (value as { richText: { text: string }[] }).richText.map((p) => p.text).join("");
    }
    if ("text" in value) return (value as { text: unknown }).text;
  }
  return value;
}

function cellToText(value: unknown): string {
  const v = plainCellValue(value);
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function csvEscape(value: string): string {
  // Same quoting rule plain CSV always needs: wrap in quotes (doubling any
  // quote already inside) whenever the field itself could be confused with
  // a delimiter or a line break.
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Reads the first worksheet of an uploaded Excel file (as an ArrayBuffer,
 * e.g. from `file.arrayBuffer()`) and renders it as plain CSV text — the
 * replacement for `XLSX.utils.sheet_to_csv(sheet)`.
 */
export async function excelArrayBufferToCsv(data: ArrayBuffer): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);
  const sheet = workbook.worksheets[0];
  const lines: string[] = [];
  sheet?.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cells[colNumber - 1] = csvEscape(cellToText(cell.value));
    });
    lines.push(cells.join(","));
  });
  return lines.join("\r\n");
}

/**
 * Reads the first worksheet of an uploaded Excel file (as an ArrayBuffer,
 * e.g. from `file.arrayBuffer()`) and renders it as an array of plain
 * objects keyed by the first row's header text — the replacement for
 * `XLSX.utils.sheet_to_json(sheet)`.
 */
export async function excelArrayBufferToObjects(data: ArrayBuffer): Promise<Record<string, unknown>[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);
  const sheet = workbook.worksheets[0];
  const rows: Record<string, unknown>[] = [];
  let headers: string[] = [];
  let isFirstRow = true;
  sheet?.eachRow({ includeEmpty: false }, (row) => {
    const values: unknown[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      values[colNumber - 1] = plainCellValue(cell.value);
    });
    if (isFirstRow) {
      headers = values.map((h) => String(h ?? "").trim());
      isFirstRow = false;
      return;
    }
    const obj: Record<string, unknown> = {};
    headers.forEach((header, i) => {
      // A blank header column is skipped entirely, same as sheet_to_json.
      if (!header) return;
      const value = values[i];
      if (value !== null && value !== undefined) obj[header] = value;
    });
    rows.push(obj);
  });
  return rows;
}
