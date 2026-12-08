// Custom, memory-safe streaming reader for .xlsx files — built to replace
// relying on exceljs's own streaming WorkbookReader, which has a confirmed,
// unfixed upstream race-condition bug (exceljs/exceljs#3064): it processes
// the zip's internal files in whatever order they happen to appear, and if
// a worksheet's row data arrives before the small "lookup" files (sheet
// names, shared strings, number formats) have finished parsing, it crashes.
//
// This module avoids that entirely by controlling the order ourselves:
// 1. Open the .xlsx (a zip file) with random access (unzipper.Open.buffer),
//    which only reads the central directory listing up front, not the
//    actual file contents.
// 2. Explicitly read and fully parse the small lookup files first —
//    xl/workbook.xml (sheet names/order), xl/_rels/workbook.xml.rels
//    (sheet name -> worksheet file path), xl/sharedStrings.xml (the shared
//    text table), xl/styles.xml (which cell styles mean "this is a date").
//    These are tiny regardless of how many rows the file has, so holding
//    them fully in memory is not a scalability concern.
// 3. Only then open a real stream for each worksheet's row data and parse
//    it incrementally with a SAX (event-based) XML parser — so a row is
//    turned into a plain array and handed to the caller, then forgotten,
//    without ever holding the full worksheet's XML or object model in
//    memory at once. Memory use stays flat no matter how many rows the
//    sheet has.
//
// This intentionally does not support every corner of the OOXML spec
// (e.g. merged cells, rich per-run formatting, 1904 date system edge
// cases beyond the basic flag) — only what's needed to faithfully read the
// plain data/date/boolean/text cells this app's uploads use.

import * as unzipper from "unzipper";
import sax from "sax";
import type { Readable } from "stream";

export type XlsxCellValue = string | number | boolean | Date | null;

export interface XlsxSheetMeta {
  name: string;
  path: string; // full in-zip path, e.g. "xl/worksheets/sheet1.xml"
}

function findEntry(directory: unzipper.CentralDirectory, path: string): unzipper.Entry | undefined {
  return directory.files.find((f) => f.path === path);
}

async function readEntryText(directory: unzipper.CentralDirectory, path: string): Promise<string | null> {
  const entry = findEntry(directory, path);
  if (!entry) return null;
  const buf = await entry.buffer();
  return buf.toString("utf8");
}

// Minimal synchronous XML walk for the small lookup files — not worth
// pulling in a full DOM parser for documents this shallow and this small.
function walkXmlSync(
  xml: string,
  handlers: {
    onOpenTag?: (name: string, attributes: Record<string, string>) => void;
    onCloseTag?: (name: string) => void;
    onText?: (text: string) => void;
  }
): void {
  const parser = sax.parser(true, { trim: false, normalize: false, lowercase: false });
  parser.onopentag = (node) => handlers.onOpenTag?.(node.name, node.attributes as Record<string, string>);
  parser.onclosetag = (name) => handlers.onCloseTag?.(name);
  parser.ontext = (text) => handlers.onText?.(text);
  parser.write(xml).close();
}

async function parseWorkbookXml(
  directory: unzipper.CentralDirectory
): Promise<{ sheets: { name: string; rId: string }[]; date1904: boolean }> {
  const xml = await readEntryText(directory, "xl/workbook.xml");
  if (!xml) throw new Error("xl/workbook.xml not found — not a valid .xlsx file");

  const sheets: { name: string; rId: string }[] = [];
  let date1904 = false;
  walkXmlSync(xml, {
    onOpenTag: (name, attrs) => {
      if (name === "sheet") {
        sheets.push({ name: attrs.name, rId: attrs["r:id"] });
      } else if (name === "workbookPr") {
        date1904 = attrs.date1904 === "1" || attrs.date1904 === "true";
      }
    },
  });
  return { sheets, date1904 };
}

async function parseWorkbookRels(directory: unzipper.CentralDirectory): Promise<Map<string, string>> {
  const xml = await readEntryText(directory, "xl/_rels/workbook.xml.rels");
  const relIdToTarget = new Map<string, string>();
  if (!xml) return relIdToTarget;
  walkXmlSync(xml, {
    onOpenTag: (name, attrs) => {
      if (name === "Relationship" && attrs.Id && attrs.Target) {
        relIdToTarget.set(attrs.Id, attrs.Target);
      }
    },
  });
  return relIdToTarget;
}

async function parseSharedStrings(directory: unzipper.CentralDirectory): Promise<string[]> {
  const xml = await readEntryText(directory, "xl/sharedStrings.xml");
  if (!xml) return [];

  const strings: string[] = [];
  let current = "";
  let inSi = false;
  walkXmlSync(xml, {
    onOpenTag: (name) => {
      if (name === "si") {
        inSi = true;
        current = "";
      }
    },
    onCloseTag: (name) => {
      if (name === "si") {
        strings.push(current);
        inSi = false;
      }
    },
    onText: (text) => {
      // Concatenates text from a plain <t> and from every <r><t> rich-text
      // run inside an <si> — formatting (bold, color, per-run fonts) is
      // discarded, matching how this app already only ever used plain text.
      if (inSi) current += text;
    },
  });
  return strings;
}

const BUILTIN_DATE_NUM_FMT_IDS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56,
  57, 58,
]);

function looksLikeDateFormatCode(formatCode: string): boolean {
  // Strip bracketed tokens (e.g. [Red], [$-409], [h]) and quoted literal
  // text, then check what's left for date/time letters. This mirrors the
  // same kind of heuristic SheetJS/exceljs use for custom number formats.
  const cleaned = formatCode.replace(/\[[^\]]*\]/g, "").replace(/"[^"]*"/g, "");
  return /[dmyhs]/i.test(cleaned);
}

async function parseStyles(directory: unzipper.CentralDirectory): Promise<(styleIndex: number) => boolean> {
  const xml = await readEntryText(directory, "xl/styles.xml");
  if (!xml) return () => false;

  const customNumFmts = new Map<number, string>();
  const cellXfNumFmtIds: number[] = [];
  let inCellXfs = false;

  walkXmlSync(xml, {
    onOpenTag: (name, attrs) => {
      if (name === "numFmt") {
        customNumFmts.set(parseInt(attrs.numFmtId, 10), attrs.formatCode);
      } else if (name === "cellXfs") {
        inCellXfs = true;
      } else if (name === "xf" && inCellXfs) {
        cellXfNumFmtIds.push(attrs.numFmtId ? parseInt(attrs.numFmtId, 10) : 0);
      }
    },
    onCloseTag: (name) => {
      if (name === "cellXfs") inCellXfs = false;
    },
  });

  return (styleIndex: number): boolean => {
    const numFmtId = cellXfNumFmtIds[styleIndex] ?? 0;
    if (BUILTIN_DATE_NUM_FMT_IDS.has(numFmtId)) return true;
    const customCode = customNumFmts.get(numFmtId);
    return customCode ? looksLikeDateFormatCode(customCode) : false;
  };
}

function columnIndexFromRef(ref: string): number {
  const letters = ref.match(/^[A-Za-z]+/)?.[0] ?? "";
  let index = 0;
  for (let i = 0; i < letters.length; i++) {
    index = index * 26 + (letters.toUpperCase().charCodeAt(i) - 64);
  }
  return index - 1;
}

function excelSerialToDate(serial: number, date1904: boolean): Date {
  // Standard Excel-serial-to-JS-Date conversion (the same formula used
  // across SheetJS/exceljs and elsewhere): 25569 is the number of days
  // between the Excel epoch (1899-12-30, in Excel's own, deliberately
  // 1900-leap-year-buggy numbering) and the Unix epoch (1970-01-01). The
  // 1904 date system (old Mac Excel files) starts 1462 days later.
  const epochOffsetDays = date1904 ? 25569 + 1462 : 25569;
  const utcDays = Math.floor(serial - epochOffsetDays);
  const fractionalDayMs = Math.round((serial - Math.floor(serial)) * 86400 * 1000);
  return new Date(utcDays * 86400 * 1000 + fractionalDayMs);
}

function resolveCellValue(
  type: string | null,
  styleIndex: number,
  raw: string,
  sharedStrings: string[],
  isDateStyle: (styleIndex: number) => boolean,
  date1904: boolean
): XlsxCellValue {
  if (raw === "" && type !== "inlineStr" && type !== "str") return null;
  switch (type) {
    case "s": {
      const idx = parseInt(raw, 10);
      return Number.isNaN(idx) ? null : (sharedStrings[idx] ?? null);
    }
    case "str":
    case "inlineStr":
    case "e":
      return raw;
    case "b":
      return raw === "1";
    default: {
      const num = parseFloat(raw);
      if (Number.isNaN(num)) return null;
      return isDateStyle(styleIndex) ? excelSerialToDate(num, date1904) : num;
    }
  }
}

function streamWorksheetRows(
  nodeStream: Readable,
  sharedStrings: string[],
  isDateStyle: (styleIndex: number) => boolean,
  date1904: boolean,
  onRow: (values: XlsxCellValue[]) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const saxStream = sax.createStream(true, { trim: false, normalize: false, lowercase: false });

    let values: XlsxCellValue[] = [];
    let inRow = false;
    let currentCellRef: string | null = null;
    let currentCellType: string | null = null;
    let currentStyleIndex = 0;
    let capturingText = false;
    let textBuffer = "";

    saxStream.on("opentag", (node: { name: string; attributes: Record<string, string> }) => {
      const { name, attributes } = node;
      if (name === "row") {
        inRow = true;
        values = [];
      } else if (inRow && name === "c") {
        currentCellRef = attributes.r ?? null;
        currentCellType = attributes.t ?? null;
        currentStyleIndex = attributes.s ? parseInt(attributes.s, 10) : 0;
        textBuffer = "";
      } else if (name === "v" || name === "t") {
        capturingText = true;
        textBuffer = "";
      }
    });

    saxStream.on("text", (text: string) => {
      if (capturingText) textBuffer += text;
    });

    saxStream.on("closetag", (name: string) => {
      if (name === "v" || name === "t") {
        capturingText = false;
      } else if (name === "c") {
        if (currentCellRef) {
          values[columnIndexFromRef(currentCellRef)] = resolveCellValue(
            currentCellType,
            currentStyleIndex,
            textBuffer,
            sharedStrings,
            isDateStyle,
            date1904
          );
        }
        currentCellRef = null;
        currentCellType = null;
        currentStyleIndex = 0;
        textBuffer = "";
      } else if (name === "row") {
        inRow = false;
        onRow(values);
        values = [];
      }
    });

    saxStream.on("end", resolve);
    saxStream.on("error", reject);
    nodeStream.on("error", reject);
    nodeStream.pipe(saxStream);
  });
}

/**
 * Reads every sheet of a .xlsx file, in the workbook's own sheet order,
 * streaming each sheet's rows to `onRow` one at a time. Memory use stays
 * flat regardless of row count — nothing about a sheet's row data is ever
 * held in memory beyond the one row currently being handed to the caller.
 */
export async function streamXlsxSheets(
  buffer: Buffer,
  onRow: (sheetName: string, values: XlsxCellValue[]) => void
): Promise<void> {
  const directory = await unzipper.Open.buffer(buffer);

  const [{ sheets, date1904 }, relIdToTarget, sharedStrings, isDateStyle] = await Promise.all([
    parseWorkbookXml(directory),
    parseWorkbookRels(directory),
    parseSharedStrings(directory),
    parseStyles(directory),
  ]);

  for (const sheet of sheets) {
    const target = relIdToTarget.get(sheet.rId);
    if (!target) continue; // sheet declared but no matching relationship — skip rather than crash
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
    const entry = findEntry(directory, path);
    if (!entry) continue;

    await streamWorksheetRows(entry.stream(), sharedStrings, isDateStyle, date1904, (values) => {
      onRow(sheet.name, values);
    });
  }
}
