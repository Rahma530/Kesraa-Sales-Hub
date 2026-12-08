// Browser-side (Web Worker) zip access for our custom streaming .xlsx
// reader, used by the Leads/Customers upload forms — see
// src/lib/xlsx-stream-reader.ts and src/lib/xlsx-stream/core.ts for the
// full rationale and the shared row-parsing logic this file feeds.
//
// `unzipper` (used on the server) relies on Node's own zlib bindings and
// Node streams, so it isn't usable here — `fflate` is a small, dependency-
// free library that works the same way in both Node and the browser, which
// is why it's used here instead.
//
// This still has to read the whole uploaded file into memory as one
// compressed ArrayBuffer first (unavoidable — that's how File reading
// already worked before this change, in both the old `xlsx` library and
// exceljs), but it never holds the worksheet's *decompressed* XML or a
// parsed cell/row object model in memory all at once — the real cost at
// scale, which both xlsx and exceljs's plain loaders pay regardless of
// row count.
//
// Two passes over the same buffer, deliberately kept separate (mirroring
// the server-side reader's own fixed-order approach, for the same reason:
// avoiding exceljs's streaming-reader race condition by never guessing at
// file order):
//   1. `unzipSync` with a filter — authoritative, central-directory-based,
//      reliable for any valid .xlsx — to read the small lookup files
//      (sheet list, shared strings, number formats) fully. These are tiny
//      regardless of row count, so this is not a scalability concern.
//   2. A streaming `Unzip` pass, now that the lookup tables from step 1
//      are ready, decompressing only the one worksheet we need and
//      handing its decompressed chunks straight to the shared SAX row
//      parser as they arrive — never holding the full worksheet XML text
//      at once.
import { Unzip, UnzipInflate, unzipSync } from "fflate";
import {
  createRowSaxParser,
  parseSharedStringsText,
  parseStylesText,
  parseWorkbookRelsText,
  parseWorkbookXmlText,
  type XlsxCellValue,
} from "@/lib/xlsx-stream/core";

const METADATA_PATHS = new Set(["xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml"]);

/**
 * Streams the *first* worksheet of a .xlsx file (matching what this app's
 * browser-side upload forms have always only ever read), calling `onRow`
 * once per row. Returns the sheet's own name. Memory use for the worksheet
 * itself stays flat regardless of row count.
 */
export async function streamFirstSheetRows(
  data: Uint8Array,
  onRow: (values: XlsxCellValue[]) => void
): Promise<string | null> {
  const metadataFiles = unzipSync(data, { filter: (file) => METADATA_PATHS.has(file.name) });
  // One-shot decode (no `{ stream: true }`) — fine to reuse for each of
  // these small, independent, already-complete byte arrays.
  const metadataDecoder = new TextDecoder("utf-8");

  const workbookXmlBytes = metadataFiles["xl/workbook.xml"];
  if (!workbookXmlBytes) throw new Error("xl/workbook.xml not found — not a valid .xlsx file");

  const { sheets, date1904 } = parseWorkbookXmlText(metadataDecoder.decode(workbookXmlBytes));
  const relsBytes = metadataFiles["xl/_rels/workbook.xml.rels"];
  const relIdToTarget = relsBytes ? parseWorkbookRelsText(metadataDecoder.decode(relsBytes)) : new Map<string, string>();
  const sharedStringsBytes = metadataFiles["xl/sharedStrings.xml"];
  const sharedStrings = sharedStringsBytes ? parseSharedStringsText(metadataDecoder.decode(sharedStringsBytes)) : [];
  const stylesBytes = metadataFiles["xl/styles.xml"];
  const isDateStyle = stylesBytes ? parseStylesText(metadataDecoder.decode(stylesBytes)) : () => false;

  const firstSheet = sheets[0];
  if (!firstSheet) return null;
  const target = relIdToTarget.get(firstSheet.rId);
  if (!target) return null;
  const worksheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target}`;

  await new Promise<void>((resolve, reject) => {
    const rowParser = createRowSaxParser(sharedStrings, isDateStyle, date1904, onRow, reject);
    // A fresh decoder for this one worksheet's chunk sequence, kept across
    // calls ({ stream: true }) so a multi-byte UTF-8 character split across
    // two chunks still decodes correctly.
    const worksheetDecoder = new TextDecoder("utf-8");
    let found = false;

    const unzip = new Unzip((file) => {
      if (file.name !== worksheetPath) return; // don't decompress anything we don't need
      found = true;
      file.ondata = (err, chunk, final) => {
        if (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
          return;
        }
        rowParser.write(worksheetDecoder.decode(chunk, { stream: !final }));
        if (final) {
          rowParser.close();
          resolve();
        }
      };
      file.start();
    });
    unzip.register(UnzipInflate);

    try {
      unzip.push(data, true);
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    if (!found) resolve(); // sheet file wasn't present in the archive at all
  });

  return firstSheet.name;
}
