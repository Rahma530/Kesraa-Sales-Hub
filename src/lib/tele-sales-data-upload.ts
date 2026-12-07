import ExcelJS from "exceljs";
import { Readable } from "stream";

export type DataRow = {
  phone: string;
  storeUrl?: string;
  answered: boolean;
  meetingHeld: boolean;
  followUpDate?: Date;
  comment?: string;
  comment2?: string;
};

export type ParsedDataWorkbook = {
  // Sheet/tab name → rows that belong to it. The caller matches the tab
  // name against an employee's name — this function knows nothing about
  // employees.
  bySheet: Record<string, DataRow[]>;
};

function normalizeHeader(h: string) {
  return String(h ?? "").trim().toLowerCase();
}

// العمود الأول في الأعمدة دي اللي وصلنا في ملف الاختبار؛ باقي القيم أسماء
// بديلة محتملة لو الصياغة اتغيرت شوية.
const PHONE_HEADERS = ["phone number", "phone", "رقم الهاتف", "الهاتف"];
const STORE_URL_HEADERS = ["store link", "storeurl", "رابط المتجر", "لينك المتجر"];
const ANSWERED_HEADERS = ["answer", "answered", "رد"];
const MEETING_HEADERS = ["held meeting", "meeting held", "اجتماع"];
const FOLLOW_DATE_HEADERS = ["date follow", "follow date", "تاريخ المتابعة"];
const COMMENT_HEADERS = ["comment", "تعليق"];
const COMMENT2_HEADERS = ["comment 2", "comment2", "تعليق 2"];

function findColumn(headers: string[], candidates: string[]): number {
  return headers.findIndex((h) => candidates.includes(h));
}

function toBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const s = String(value ?? "").trim().toLowerCase();
  return s === "true" || s === "1" || s === "yes" || s === "نعم";
}

function toPhone(value: unknown): string {
  if (typeof value === "number") {
    // Excel stores a long phone number as a float (e.g. 966500200598.0) —
    // round-trip through a plain integer string so it doesn't come out as
    // "966500200598.0" or scientific notation.
    return String(Math.trunc(value));
  }
  return String(value ?? "").trim();
}

function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return value;
  // exceljs already resolves Excel's date-serial cells into JS Date objects
  // for us (unlike the old xlsx-based parser, which needed a manual
  // XLSX.SSF.parse_date_code step) — a plain string is the only other
  // shape worth handling here, for a date typed in as free text.
  if (typeof value === "string" && value.trim()) {
    const d = new Date(value);
    return isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

// Cell values from exceljs can come back as more than plain strings/numbers
// — a hyperlink cell is `{ text, hyperlink }`, a rich-text cell is
// `{ richText: [...] }`, a formula cell is `{ formula, result }`. Reduce any
// of these down to the plain display value our parsing logic expects.
function plainCellValue(value: unknown): unknown {
  if (value && typeof value === "object") {
    if ("result" in value) return (value as { result: unknown }).result;
    if ("text" in value) return (value as { text: unknown }).text;
    if ("richText" in value) {
      return (value as { richText: { text: string }[] }).richText.map((p) => p.text).join("");
    }
  }
  return value;
}

/**
 * يقرا Workbook فيه sheet/tab منفصل لكل موظفة، ويرجع صفوف كل tab منظمة.
 * بيتجاهل تمامًا أي صف من غير رقم تليفون حقيقي (زي صفوف الأمثلة
 * التوضيحية الموجودة في ملف الاختبار).
 *
 * بيقرا الملف بالتدفق (streaming) صف صف بدل ما يحمّل الـ workbook كامل في
 * الذاكرة دفعة واحدة — عشان استهلاك الذاكرة يفضل شبه ثابت حتى لو حجم
 * الملف المرفوع كبر كتير مستقبلاً.
 */
export async function parseTeleSalesDataWorkbook(buffer: Buffer): Promise<ParsedDataWorkbook> {
  const bySheet: Record<string, DataRow[]> = {};
  const workbookReader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from(buffer), {
    entries: "emit",
    sharedStrings: "cache",
    // "styles" has to be cached (not "ignore") — it's what lets exceljs
    // recognize a date-formatted cell and hand us back a real JS Date
    // instead of the raw Excel day-number underneath it.
    styles: "cache",
    hyperlinks: "ignore",
    worksheets: "emit",
  });

  for await (const worksheetReader of workbookReader) {
    let headers: string[] = [];
    let phoneCol = -1;
    let storeUrlCol = -1;
    let answeredCol = -1;
    let meetingCol = -1;
    let followDateCol = -1;
    let commentCol = -1;
    let comment2Col = -1;
    let isHeaderRow = true;
    const rows: DataRow[] = [];

    for await (const row of worksheetReader) {
      // row.values can be a sparse array (exceljs skips genuinely untouched
      // cells), so rebuild it explicitly with includeEmpty — this keeps the
      // same 0-based, gap-free shape the rest of this function expects,
      // matching the old xlsx `{ header: 1 }` matrix mode exactly.
      const values: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        values[colNumber - 1] = plainCellValue(cell.value);
      });

      if (isHeaderRow) {
        headers = values.map((h) => normalizeHeader(String(h ?? "")));
        phoneCol = findColumn(headers, PHONE_HEADERS);
        storeUrlCol = findColumn(headers, STORE_URL_HEADERS);
        answeredCol = findColumn(headers, ANSWERED_HEADERS);
        meetingCol = findColumn(headers, MEETING_HEADERS);
        followDateCol = findColumn(headers, FOLLOW_DATE_HEADERS);
        commentCol = findColumn(headers, COMMENT_HEADERS);
        comment2Col = findColumn(headers, COMMENT2_HEADERS);
        isHeaderRow = false;
        continue;
      }

      if (phoneCol === -1) continue; // sheet مش بالشكل المتوقع — متجاهله

      const rawPhone = values[phoneCol];
      if (rawPhone === null || rawPhone === undefined || String(rawPhone).trim() === "") continue;
      const phone = toPhone(rawPhone);
      if (!phone) continue;

      rows.push({
        phone,
        storeUrl: storeUrlCol !== -1 ? (values[storeUrlCol] ? String(values[storeUrlCol]).trim() : undefined) : undefined,
        answered: answeredCol !== -1 ? toBool(values[answeredCol]) : false,
        meetingHeld: meetingCol !== -1 ? toBool(values[meetingCol]) : false,
        followUpDate: followDateCol !== -1 ? toDate(values[followDateCol]) : undefined,
        comment: commentCol !== -1 ? (values[commentCol] ? String(values[commentCol]).trim() : undefined) : undefined,
        comment2: comment2Col !== -1 ? (values[comment2Col] ? String(values[comment2Col]).trim() : undefined) : undefined,
      });
    }

    // exceljs's own type declarations don't expose `.name` on WorksheetReader
    // even though it's really there at runtime (confirmed directly against
    // the library) — a gap in their .d.ts, not something unsafe here.
    const sheetName = (worksheetReader as unknown as { name: string }).name;
    if (rows.length > 0) bySheet[sheetName.trim()] = rows;
  }

  return { bySheet };
}
