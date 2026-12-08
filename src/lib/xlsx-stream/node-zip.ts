// Node-side zip access for our custom streaming .xlsx reader, used by the
// server-side Tele-Sales upload path. See src/lib/xlsx-stream-reader.ts for
// the full rationale, and src/lib/xlsx-stream/core.ts for the shared,
// platform-agnostic row-parsing logic this file feeds.
import * as unzipper from "unzipper";
import {
  createRowSaxParser,
  parseSharedStringsText,
  parseStylesText,
  parseWorkbookRelsText,
  parseWorkbookXmlText,
  type XlsxCellValue,
} from "@/lib/xlsx-stream/core";

function findEntry(directory: unzipper.CentralDirectory, path: string): unzipper.Entry | undefined {
  return directory.files.find((f) => f.path === path);
}

async function readEntryText(directory: unzipper.CentralDirectory, path: string): Promise<string | null> {
  const entry = findEntry(directory, path);
  if (!entry) return null;
  const buf = await entry.buffer();
  return buf.toString("utf8");
}

/**
 * Reads every sheet of a .xlsx file, in the workbook's own sheet order,
 * streaming each sheet's rows to `onRow` one at a time. Memory use stays
 * flat regardless of row count — nothing about a sheet's row data is ever
 * held in memory beyond the one row currently being handed to the caller.
 *
 * `unzipper.Open.buffer` only reads the zip's central directory listing up
 * front (cheap, independent of file size); the small lookup files (sheet
 * names, shared strings, number formats) are then read fully — deliberately,
 * in a fixed order we control, which is what sidesteps exceljs's own
 * streaming reader's race condition (exceljs/exceljs#3064) — before any
 * worksheet's row data is streamed.
 */
export async function streamXlsxSheets(
  buffer: Buffer,
  onRow: (sheetName: string, values: XlsxCellValue[]) => void
): Promise<void> {
  const directory = await unzipper.Open.buffer(buffer);

  const [workbookXmlText, relsXmlText, sharedStringsXmlText, stylesXmlText] = await Promise.all([
    readEntryText(directory, "xl/workbook.xml"),
    readEntryText(directory, "xl/_rels/workbook.xml.rels"),
    readEntryText(directory, "xl/sharedStrings.xml"),
    readEntryText(directory, "xl/styles.xml"),
  ]);
  if (!workbookXmlText) throw new Error("xl/workbook.xml not found — not a valid .xlsx file");

  const { sheets, date1904 } = parseWorkbookXmlText(workbookXmlText);
  const relIdToTarget = relsXmlText ? parseWorkbookRelsText(relsXmlText) : new Map<string, string>();
  const sharedStrings = sharedStringsXmlText ? parseSharedStringsText(sharedStringsXmlText) : [];
  const isDateStyle = stylesXmlText ? parseStylesText(stylesXmlText) : () => false;

  for (const sheet of sheets) {
    const target = relIdToTarget.get(sheet.rId);
    if (!target) continue; // sheet declared but no matching relationship — skip rather than crash
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    const entry = findEntry(directory, path);
    if (!entry) continue;

    await new Promise<void>((resolve, reject) => {
      const rowParser = createRowSaxParser(
        sharedStrings,
        isDateStyle,
        date1904,
        (values) => onRow(sheet.name, values),
        reject
      );
      const nodeStream = entry.stream();
      nodeStream.on("data", (chunk: Buffer) => rowParser.write(chunk.toString("utf8")));
      nodeStream.on("end", () => {
        rowParser.close();
        resolve();
      });
      nodeStream.on("error", reject);
    });
  }
}
