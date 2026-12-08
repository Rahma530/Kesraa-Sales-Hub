"use client";

// Small browser-side Excel-reading helpers, built on our own custom
// streaming .xlsx reader (src/lib/xlsx-stream/browser-zip.ts) instead of
// exceljs — see src/lib/xlsx-stream-reader.ts for the full rationale.
// exceljs's plain (non-streaming) loader holds the whole parsed workbook
// object model in memory at once, same as the `xlsx` library it replaced;
// at the row counts this app's uploads can now reach (confirmed: hundreds
// of thousands of rows), that's not safe here either, even though this
// path only ever affects the uploading person's own browser tab.
import type { XlsxCellValue } from "@/lib/xlsx-stream/core";
import { streamFirstSheetRows } from "@/lib/xlsx-stream/browser-zip";

function cellToText(value: XlsxCellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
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
  const lines: string[] = [];
  await streamFirstSheetRows(new Uint8Array(data), (values) => {
    if (values.length === 0) return;
    lines.push(values.map((v) => csvEscape(cellToText(v))).join(","));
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
  const rows: Record<string, unknown>[] = [];
  let headers: string[] = [];
  let isFirstRow = true;

  await streamFirstSheetRows(new Uint8Array(data), (values) => {
    if (values.length === 0) return;
    if (isFirstRow) {
      headers = values.map((h) => cellToText(h).trim());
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
