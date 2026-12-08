// Server-side .xlsx *writing* helper — a different concern from everything
// in src/lib/xlsx-stream/ (which only ever reads/parses an .xlsx someone
// else handed us). Writing doesn't have the same memory risk reading an
// arbitrary uploaded file does: the caller controls exactly how many rows
// go in (export routes already cap this — see MAX_EXPORT_ROWS in
// src/app/api/leads/export/route.ts), so using exceljs here is fine. Its
// streaming WorkbookWriter is also what this app's own test fixtures
// (tele-sales-data-upload.test.ts's 300k-row benchmark, etc.) were already
// built with, with no issues — the bug that made exceljs unsafe for
// *reading* (exceljs/exceljs#3064) lives entirely in its WorkbookReader,
// a separate, unrelated code path from the writer used here.
import ExcelJS from "exceljs";
import { PassThrough } from "stream";

export type XlsxExportCellValue = string | number | Date | boolean | null | undefined;

export interface XlsxExportWriter {
  /** The file's bytes as they're produced — pipe this straight into an
   * HTTP response (or anything else) as soon as you have it; don't wait
   * for `finish()` first. */
  stream: PassThrough;
  /** Appends one row. Can be called any number of times, spread across as
   * many awaits as the caller needs in between (e.g. fetching the next
   * page of a paginated DB query) — nothing about earlier rows is held
   * onto beyond what exceljs's own writer needs to flush them. */
  writeRow(row: XlsxExportCellValue[]): void;
  /** Call once, after the last `writeRow` — finalizes the sheet and the
   * file. The stream only ends (and whatever's reading it only sees EOF)
   * after this resolves. */
  finish(): Promise<void>;
}

/**
 * Lower-level writer for when rows arrive over time (e.g. one database
 * page at a time) rather than as one array already in hand — see
 * src/app/api/leads/export/route.ts, which paginates through however many
 * Leads match a filter and feeds them to this one row at a time, so a
 * single export can cover far more than what fits in one Prisma query.
 */
export function createXlsxExportWriter(sheetName: string, headers: string[]): XlsxExportWriter {
  const passThrough = new PassThrough();
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: passThrough,
    useStyles: true,
    useSharedStrings: true,
  });
  const sheet = workbook.addWorksheet(sheetName);

  const headerRow = sheet.addRow(headers);
  headerRow.font = { bold: true };
  headerRow.commit();

  return {
    stream: passThrough,
    writeRow(row) {
      sheet.addRow(row).commit();
    },
    async finish() {
      sheet.commit();
      await workbook.commit();
    },
  };
}

/**
 * Simpler one-shot version for when every row is already in hand as a
 * plain array — rows are still written and flushed incrementally as they
 * go, rather than building the whole workbook in memory before sending
 * anything.
 */
export function createXlsxExportStream(sheetName: string, headers: string[], rows: XlsxExportCellValue[][]): PassThrough {
  const writer = createXlsxExportWriter(sheetName, headers);

  (async () => {
    try {
      for (const row of rows) {
        writer.writeRow(row);
      }
      await writer.finish();
    } catch (err) {
      writer.stream.destroy(err instanceof Error ? err : new Error(String(err)));
    }
  })();

  return writer.stream;
}
