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

/**
 * Starts writing an .xlsx file to a Node stream (suitable for piping
 * straight into an HTTP response) and returns that stream immediately —
 * rows are written and flushed incrementally as `rows` is consumed, rather
 * than building the whole workbook in memory before sending anything.
 */
export function createXlsxExportStream(sheetName: string, headers: string[], rows: XlsxExportCellValue[][]): PassThrough {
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

  (async () => {
    try {
      for (const row of rows) {
        sheet.addRow(row).commit();
      }
      sheet.commit();
      await workbook.commit();
    } catch (err) {
      passThrough.destroy(err instanceof Error ? err : new Error(String(err)));
    }
  })();

  return passThrough;
}
