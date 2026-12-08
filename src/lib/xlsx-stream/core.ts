// Platform-agnostic core of our custom streaming .xlsx reader — no Node-only
// APIs here (no `Buffer`, no `stream`), so this same file is shared by both
// the server-side reader (src/lib/xlsx-stream/node-zip.ts, built on
// `unzipper`) and the browser-side reader (src/lib/xlsx-stream/browser-zip.ts,
// built on `fflate`, used inside the Web Worker for the Leads/Customers
// upload forms). Keeping this logic in one place means both platforms
// interpret cells, dates and shared strings identically — see
// src/lib/xlsx-stream-reader.ts for the full rationale behind streaming
// this ourselves instead of using exceljs's (buggy) or xlsx's (unpatched,
// fully-in-memory) readers.
import sax from "sax";

export type XlsxCellValue = string | number | boolean | Date | null;

export interface XlsxSheetRef {
  name: string;
  rId: string;
}

// Minimal synchronous XML walk for the small lookup files (sheet list,
// relationships, shared strings, styles) — these are always tiny
// (independent of row count), so parsing them in one shot is fine; only the
// worksheet row data itself needs true chunk-by-chunk streaming (below).
export function walkXmlSync(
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

export function parseWorkbookXmlText(xml: string): { sheets: XlsxSheetRef[]; date1904: boolean } {
  const sheets: XlsxSheetRef[] = [];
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

export function parseWorkbookRelsText(xml: string): Map<string, string> {
  const relIdToTarget = new Map<string, string>();
  walkXmlSync(xml, {
    onOpenTag: (name, attrs) => {
      if (name === "Relationship" && attrs.Id && attrs.Target) {
        relIdToTarget.set(attrs.Id, attrs.Target);
      }
    },
  });
  return relIdToTarget;
}

export function parseSharedStringsText(xml: string): string[] {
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
      // discarded, which is all this app ever needed from these cells.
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

export function parseStylesText(xml: string): (styleIndex: number) => boolean {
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

export interface RowSaxParser {
  /** Feed the next chunk of a worksheet's raw XML text. Can be called many
   * times with partial chunks — the parser buffers correctly across
   * chunk boundaries, so a `<row>`/`<c>`/`<v>` split across two chunks
   * still parses correctly. */
  write(chunk: string): void;
  /** Call once, after the final chunk, to flush and finish. */
  close(): void;
}

/**
 * Builds an incremental row parser for one worksheet's XML: as `<row>`
 * elements complete, `onRow` is called with that row's values as a sparse,
 * 0-indexed array (gaps for cells the sheet never wrote, matching the old
 * exceljs `eachCell({ includeEmpty: true })` shape this app's parsing logic
 * already expects). Nothing about earlier rows is retained afterward —
 * memory use depends only on how large a single row is, never on how many
 * rows the sheet has.
 */
export function createRowSaxParser(
  sharedStrings: string[],
  isDateStyle: (styleIndex: number) => boolean,
  date1904: boolean,
  onRow: (values: XlsxCellValue[]) => void,
  onError?: (err: Error) => void
): RowSaxParser {
  const parser = sax.parser(true, { trim: false, normalize: false, lowercase: false });
  if (onError) {
    parser.onerror = (err) => onError(err instanceof Error ? err : new Error(String(err)));
  }

  let values: XlsxCellValue[] = [];
  let inRow = false;
  let currentCellRef: string | null = null;
  let currentCellType: string | null = null;
  let currentStyleIndex = 0;
  let capturingText = false;
  let textBuffer = "";

  parser.onopentag = (node) => {
    const { name, attributes } = node as { name: string; attributes: Record<string, string> };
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
  };

  parser.ontext = (text) => {
    if (capturingText) textBuffer += text;
  };

  parser.onclosetag = (name) => {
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
  };

  return {
    write(chunk: string) {
      parser.write(chunk);
    },
    close() {
      parser.close();
    },
  };
}
