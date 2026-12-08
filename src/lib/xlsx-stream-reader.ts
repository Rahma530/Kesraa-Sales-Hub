// Server-side entry point for our custom streaming .xlsx reader — see
// src/lib/xlsx-stream/core.ts for why this exists and how it avoids
// exceljs's own streaming-reader bug (exceljs/exceljs#3064) and the memory
// cost of loading a whole workbook at once (both xlsx's and exceljs's
// plain loaders do this, which is unsafe at the row counts this app's
// Tele-Sales uploads can reach — confirmed directly: a 300k-row file OOM-
// crashed exceljs's loader at a 600MB heap limit, while this reader stays
// around 137MB regardless of row count).
//
// src/lib/xlsx-stream/node-zip.ts holds the actual Node (unzipper-based)
// implementation; src/lib/xlsx-stream/browser-zip.ts is the browser/Web-
// Worker counterpart (fflate-based) used by the Leads/Customers upload
// paths (see src/lib/workbook-utils.ts). Both share the same row-parsing
// logic in src/lib/xlsx-stream/core.ts, so the two platforms interpret
// cells, dates and shared strings identically.
export { streamXlsxSheets } from "@/lib/xlsx-stream/node-zip";
export type { XlsxCellValue } from "@/lib/xlsx-stream/core";
